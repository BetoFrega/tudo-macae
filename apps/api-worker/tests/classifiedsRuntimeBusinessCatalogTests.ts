import { expect, test, vi } from "vitest";
import { z } from "zod";
import { createClassifiedsPersistence, createClassifiedsCapabilities } from "../classifieds";
import type { OfferEvent } from "../lib/offerEvents";
import { ad, adFields, call, capability, category, classifiedsDatabase, now, ownerActor, profile } from "./classifiedsRuntimeHarness";

const subcategory = (id: string, categoryId: string, isActive = true) => ({ kind: "subcategory", id, namespace: categoryId, body: { name: id, slug: id, order: 1, isActive, categoryId } });
const business = (id: string, title: string, extra: object = {}) => {
  const base = profile(id);
  return { ...base, body: { ...base.body, title, ...extra } };
};
const page = z.object({ items: z.array(z.object({ id: z.string() })), nextCursor: z.string().optional() });
const ids = z.array(z.object({ id: z.string() })).transform(items => items.map(item => item.id));
const anonymous = { actor: undefined };

async function seed(...records: object[]) {
  const result = await call({ action: "importRecords", records });
  expect(result.error, result.message).toBeUndefined();
}

async function catalogTaxonomy() {
  await seed(
    category("category"), subcategory("subcategory", "category"),
    category("other"), subcategory("retired", "other", false),
  );
}

test("business catalog lists eligible D1 profiles by normalized title, filters and pages without a session", async () => {
  await catalogTaxonomy();
  await seed(
    business("b", "Bravo"), business("a", "álamo"), business("c", "Charlie"),
    business("no-contact", "Delta", { contacts: [] }),
    business("retired-area", "Eco", { activityAreas: [{ categoryId: "other", subcategoryId: "retired" }] }),
  );

  const first = page.parse((await capability("business.list", { limit: 2 }, anonymous)).value);
  expect(first.items).toHaveLength(2);
  const second = page.parse((await capability("business.list", { limit: 2, cursor: first.nextCursor }, anonymous)).value);
  expect(second.nextCursor).toBeUndefined();
  expect([...first.items, ...second.items].map(item => item.id).sort()).toEqual(["a", "b", "c"]);

  expect(ids.parse(page.parse((await capability("business.list", { namePrefix: "Alamo" }, anonymous)).value).items)).toEqual(["a"]);
  expect(ids.parse(page.parse((await capability("business.list", { activityArea: { categoryId: "category", subcategoryId: "subcategory" } }, anonymous)).value).items).sort()).toEqual(["a", "b", "c"]);
  expect(ids.parse(page.parse((await capability("business.list", { categoryId: "category" }, anonymous)).value).items).sort()).toEqual(["a", "b", "c"]);
  expect(page.parse((await capability("business.list", { activityArea: { categoryId: "other", subcategoryId: "retired" } }, anonymous)).value).items).toEqual([]);
  expect((await capability("business.list", { cursor: "invalid" }, anonymous)).error).toBe("BusinessCatalogCursorError");
});

test("business catalog finds D1 pages without an owner by a similar name, without a session", async () => {
  await catalogTaxonomy();
  await seed(
    business("claimable", "Sol Pizza", { userId: undefined, claimable: true, source: { url: "https://example.com", checkedAt: 1 } }),
    business("owned", "Pizzaria Sol"),
  );
  expect(ids.parse((await capability("business.claimableByName", { name: "Pizzaria Sol" }, anonymous)).value)).toEqual(["claimable"]);
  expect((await capability("business.claimableByName", { name: "x".repeat(101) }, anonymous)).error).toBe("ZodError");
});

test("business catalog continues past a page the byte window cut short", async () => {
  await catalogTaxonomy();
  // Transferred legacy bodies skip the 1000-character validation; three of these overflow one D1 page.
  const large = (id: string, title: string) => business(id, title, { description: "x".repeat(400_000) });
  await seed(large("a", "Alfa"), large("b", "Bravo"));
  await seed(large("c", "Charlie"), business("d", "Delta"));

  expect(ids.parse((await capability("business.sitemap", null, anonymous)).value)).toEqual(["a", "b", "c", "d"]);
  const first = page.parse((await capability("business.list", { limit: 10 }, anonymous)).value);
  const rest = first.nextCursor ? page.parse((await capability("business.list", { limit: 10, cursor: first.nextCursor }, anonymous)).value).items : [];
  expect([...first.items, ...rest].map(item => item.id).sort()).toEqual(["a", "b", "c", "d"]);
});

test("business catalog pages the rest of one read the response budget cut", async () => {
  await catalogTaxonomy();
  // 22 legacy bodies of 400 KB overflow the one-read budget of 8 pages; the rest comes from paged reads.
  const large = (index: number) => business(`l${String(index).padStart(2, "0")}`, `Legado ${String(index).padStart(2, "0")}`, { description: "x".repeat(400_000) });
  for (let index = 0; index < 22; index += 2) await seed(large(index), large(index + 1));
  await seed(business("z", "Zulu"));

  const sitemap = ids.parse((await capability("business.sitemap", null, anonymous)).value);

  expect(sitemap).toEqual([...Array.from({ length: 22 }, (_, index) => `l${String(index).padStart(2, "0")}`), "z"]);
});

test("business catalog sitemap, represented areas and preview read every D1 page", async () => {
  await catalogTaxonomy();
  await seed(...Array.from({ length: 30 }, (_, index) => business(`p${String(index).padStart(2, "0")}`, `Negócio ${String(index).padStart(2, "0")}`)));
  await seed(business("deleted-area", "Zulu", { activityAreas: [{ categoryId: "other", subcategoryId: "retired" }] }));

  const sitemap = ids.parse((await capability("business.sitemap", null, anonymous)).value);
  expect(sitemap).toHaveLength(30);
  expect(sitemap).not.toContain("deleted-area");

  expect((await capability("business.areas", null, anonymous)).value).toEqual(expect.arrayContaining([
    { categoryId: "category", subcategoryId: "subcategory" },
    { categoryId: "other", subcategoryId: "retired" },
  ]));

  const preview = ids.parse((await capability("business.preview", { categoryId: "category", civilDate: "2026-10-12" }, anonymous)).value);
  expect(preview).toHaveLength(6);
  expect(ids.parse((await capability("business.preview", { categoryId: "category", civilDate: "2026-10-12" }, anonymous)).value)).toEqual(preview);
  expect((await capability("business.preview", { categoryId: "category", civilDate: "12/10/2026" }, anonymous)).error).toBe("TypeError");
});

test("business catalog assesses the owner's own D1 profiles by id and refuses others", async () => {
  await catalogTaxonomy();
  await seed(
    business("ready", "Pronto"),
    business("retired", "Retirado", { contacts: [], activityAreas: [{ categoryId: "other", subcategoryId: "retired" }] }),
    business("foreign", "Alheio", { userId: "someone-else" }),
  );
  const owner = { actor: ownerActor };
  const readiness = z.array(z.object({ business: z.object({ id: z.string() }).nullable(), missing: z.array(z.string()) }))
    .parse((await capability("business.assessOwned", { ids: ["ready", "retired"] }, owner)).value);
  expect(readiness).toEqual([
    { business: expect.objectContaining({ id: "ready" }), missing: [] },
    { business: null, missing: ["contact", "activityArea"] },
  ]);
  expect((await capability("business.assessOwned", { ids: ["foreign"] }, owner)).error).toBe("AdvertiserProfileAccessError");
  expect((await capability("business.assessOwned", { ids: ["ready"] }, anonymous)).error).toBe("AdvertiserProfileAccessError");
  expect((await capability("business.assessOwned", { ids: "ready" }, owner)).error).toBe("ZodError");
});

test("a profile created while publishing keeps the referral once, and an existing profile never gains one", async () => {
  await catalogTaxonomy();
  await seed(business("trilhas", "Trilhas do Sana", { userId: "guide" }), business("doces", "Doces", { userId: "baker" }), business("existing", "Oficina"));
  const events: OfferEvent[] = [];
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  const { read, write } = createClassifiedsCapabilities({ persistence, actor: ownerActor, correlationId: "referral", now: () => now, recordOfferEvent: event => void events.push(event) });
  const { advertiserProfileId: _profile, ...draft } = adFields;
  const saveProfile = async (publicationId: string, input: object) => {
    await write("publications.save", { ...draft, id: publicationId });
    return z.string().parse(await write("publications.profile", { publicationId, title: "Ana", contacts: [{ number: "22999999999", isWhatsapp: true }], ...input }));
  };
  const attributed = () => events.filter(event => event.name === "business_referral_attributed");

  for (const identityType of ["business", "personal"]) {
    events.length = 0;
    const created = await saveProfile(`${identityType}-draft`, { identityType, referredBy: "trilhas" });
    expect(await read("profiles.private", { id: created })).toMatchObject({ identityType, referredBy: "trilhas" });
    await saveProfile(`${identityType}-draft`, { identityType, referredBy: "doces" });
    expect(await read("profiles.private", { id: created })).toMatchObject({ referredBy: "trilhas" });
    expect(attributed()).toEqual([expect.objectContaining({ identityId: created, referrerId: "trilhas" })]);
  }

  events.length = 0;
  await saveProfile("edit-draft", { profileId: "existing", referredBy: "trilhas" });
  expect(await read("profiles.private", { id: "existing" })).not.toHaveProperty("referredBy");
  expect(events).toEqual([]);
});

test.each([["malformed", "a b"], ["not-found", "absent"], ["not-public", "hidden"], ["own-business", "mine"]])("a %s referral does not stop the profile created while publishing", async (reason, referredBy) => {
  await catalogTaxonomy();
  await seed(business("hidden", "Sem contato", { userId: "guide", contacts: [] }), business("mine", "Minha oficina"));
  const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  const { read, write } = createClassifiedsCapabilities({ persistence, actor: ownerActor, correlationId: "referral", now: () => now });
  const { advertiserProfileId: _profile, ...draft } = adFields;
  await write("publications.save", { ...draft, id: "refused-draft" });
  const created = await write("publications.profile", { publicationId: "refused-draft", title: "Ana", identityType: "business", contacts: [{ number: "22999999999", isWhatsapp: true }], referredBy });
  expect(await read("profiles.private", { id: created })).not.toHaveProperty("referredBy");
  const ignored = info.mock.calls.map(([line]) => JSON.parse(String(line)) as { event: string }).filter(line => line.event === "business_referral_ignored");
  info.mockRestore();
  expect(ignored).toEqual([expect.objectContaining({ reason })]);
});

test("business referral persists on creation in D1 and is credited to the referrer for good once the referred Business publishes", async () => {
  await catalogTaxonomy();
  await seed(business("trilhas", "Trilhas do Sana", { userId: "guide" }));
  const owner = { actor: ownerActor };
  const guide = { actor: { ...ownerActor, uid: "guide" } };
  const created = z.string().parse((await capability("profiles.create", {
    operationId: crypto.randomUUID(), title: "Bolos da Ana", description: "", identityType: "business", referredBy: "trilhas",
    contacts: [{ number: "22999999999", isWhatsapp: true }], activityAreas: [{ categoryId: "category", subcategoryId: "subcategory" }],
  }, owner)).value);
  expect((await capability("profiles.private", { id: created }, owner)).value).toMatchObject({ referredBy: "trilhas" });
  const progress = z.array(z.object({ businessId: z.string(), validReferrals: z.number(), points: z.number() }).loose());

  expect(progress.parse((await capability("business.referralProgress", { ids: ["trilhas"] }, guide)).value))
    .toEqual([{ businessId: "trilhas", hasWhatsapp: true, hasPublishedAd: false, validReferrals: 0, points: 0, balance: 0 }]);
  await seed({ ...ad("cake", created), body: { ...ad("cake", created).body, publicationState: "published" } });
  expect(progress.parse((await capability("business.referralProgress", { ids: ["trilhas"] }, guide)).value))
    .toEqual([{ businessId: "trilhas", hasWhatsapp: true, hasPublishedAd: false, validReferrals: 1, points: 10, balance: 10 }]);
  expect(progress.parse((await capability("business.referralProgress", { ids: [created] }, owner)).value))
    .toEqual([{ businessId: created, hasWhatsapp: true, hasPublishedAd: true, validReferrals: 0, points: 10, balance: 10 }]);
  expect((await call({ action: "transaction", remove: [{ kind: "ad", id: "cake" }] })).error).toBeUndefined();
  expect(progress.parse((await capability("business.referralProgress", { ids: ["trilhas"] }, guide)).value))
    .toMatchObject([{ validReferrals: 1, points: 10 }]);
  expect((await capability("business.referralProgress", { ids: ["trilhas"] }, owner)).error).toBe("AdvertiserProfileAccessError");
});

test("business referral partners lists only public partners without a session, in the same D1 statements however many it referred", async () => {
  await catalogTaxonomy();
  const referred = (id: string, createdAt: number, extra: object = {}) => business(id, id, { referredBy: "ana", createdAt, ...extra });
  await seed(business("trilhas", "Trilhas do Sana"), business("ana", "Bolos da Ana", { referredBy: "trilhas" }), referred("bia", 1), referred("no-contact", 2, { contacts: [] }));
  const partners = z.object({ referrer: z.object({ id: z.string(), title: z.string() }).optional(), referred: z.array(z.object({ id: z.string() })) });
  const statements = (metrics: { statements: number }[]) => metrics.reduce((sum, metric) => sum + metric.statements, 0);

  const one = await capability("business.referralPartners", { id: "ana" }, anonymous);
  expect(partners.parse(one.value)).toEqual({ referrer: { id: "trilhas", title: "Trilhas do Sana" }, referred: [{ id: "bia" }] });
  await seed(referred("caio", 3), referred("duda", 4));
  const three = await capability("business.referralPartners", { id: "ana" }, anonymous);
  expect(partners.parse(three.value).referred).toEqual([{ id: "duda" }, { id: "caio" }, { id: "bia" }]);
  expect(statements(three.metrics)).toBe(statements(one.metrics));
});

test("an uncached catalog read reaches D1 a fixed number of times, whatever the catalog's size", async () => {
  // Each D1 batch is a round trip from the visitor's data center to the primary; a read that pages Perfis
  // or checks Áreas one by one grows with the catalog and took ~5 s in production.
  const areas = ["one", "two", "three", "four"].map(id => ({ categoryId: "category", subcategoryId: id }));
  await seed(category("category"), ...areas.map(area => subcategory(area.subcategoryId, "category")));
  await seed(...Array.from({ length: 60 }, (_, index) =>
    business(`p${String(index).padStart(2, "0")}`, `Negócio ${index}`, { activityAreas: [areas[index % areas.length]] })));

  const listed = await capability("business.list", { categoryId: "category" }, anonymous);

  expect(page.parse(listed.value).items).toHaveLength(20);
  expect(listed.metrics.length).toBeLessThanOrEqual(2);
});
