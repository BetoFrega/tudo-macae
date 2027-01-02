import { expect, test } from "vitest";
import { createClassifiedsPersistence } from "../classifieds";
import { preservedPhotos } from "../lib/db/classifiedsPreservedContent";
import { compose, content, day, reader, type Queue } from "./contentReportHarness";
import { now, profile, category, subcategory, save, classifiedsDatabase } from "./classifiedsRuntimeHarness";

const isPreserved = async (database: D1Database, path: string) => (await preservedPhotos(database, [path])).has(path);

test("content reported for child abuse outlives its owner's deletion, for as long as the decision asks (TDM-025 v1, TDM-047 v1, TDM-048 v1)", async () => {
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase(), observe: () => undefined });
  const database = await classifiedsDatabase();
  const ad = { kind: "ad" as const, id: "ad", body: { userId: "owner", advertiserProfileId: "profile", title: "Anúncio", text: "Texto", slug: "anuncio", categoryId: "category", subcategoryId: "subcategory", status: "active", publicationState: "published", createdAt: now, images: [{ id: "photo", path: "ads/photo.png", order: 0 }] } };
  const target = { kind: "ad" as const, id: "ad" };
  const copies = async () => (await persistence.page({ kind: "audit", namespace: "content_preserved" })).items;
  const { visitor, admin, as } = await compose();
  const report = async (reported: { kind: "ad" | "business"; id: string }, category: string) => {
    const submissionId = crypto.randomUUID();
    await visitor.write("reports.submitAnonymous", { submissionId, ...reported, category, text: "Foto de criança" });
    return submissionId;
  };
  // The largest catalog and texts that the forms accept, and more: the copy must still fit one record.
  const items = Array.from({ length: 100 }, (_, n) => ({ id: `item-${n}`, name: "界".repeat(100), description: "界".repeat(1000), visible: true, price: { mode: "on_request" } }));
  const sourced = items.map(item => ({ ...item, source: { url: `https://example.com/${"界".repeat(1900)}`, checkedAt: now } }));
  const longAds = Array.from({ length: 30 }, (_, n) => ({ ...ad, id: `long-${n}`, body: { ...ad.body, createdAt: now - 1 - n, text: "界".repeat(10_000), images: [{ id: "photo", path: `ads/long-${n}.png`, order: 0 }] } }));
  await save(profile(), category("category"), subcategory, ad, { kind: "catalog", id: "profile", body: { revision: 1, items: sourced } });
  for (let start = 0; start < longAds.length; start += 4) await save(...longAds.slice(start, start + 4));
  const fraud = await report(target, "fraud");
  expect(await copies()).toEqual([]);

  const unfounded = await report(target, "child_safety");
  expect(await isPreserved(database, "ads/photo.png")).toBe(true);
  await admin.write("reports.close", { ...target, state: "visible", reports: [fraud, unfounded], reason: "Nada encontrado" });
  expect(await copies()).toEqual([]);
  expect(await isPreserved(database, "ads/photo.png")).toBe(false);

  const founded = await report(content, "child_safety");
  const [copy, ...others] = await copies();
  expect(others).toEqual([]);
  expect(copy).toMatchObject({ id: founded, body: { targetId: "profile", content: { title: "Negócio" }, catalog: { items: items.map(({ visible: _visible, ...item }) => item) } } });
  const texts = copy!.body.ads as unknown[];
  expect(texts[0]).toMatchObject({ id: "ad", ownerId: "owner", body: { title: "Anúncio" } });
  expect(texts.length).toBeLessThan(30);
  expect(copy!.body.photos).toEqual(["profile-photos/profile/photo.jpg", "ads/photo.png", ...longAds.slice(0, 29).map(({ body }) => body.images[0]!.path)]);
  const more = [];
  for (let count = 0; count < 6; count += 1) more.push(await report(content, "child_safety"));
  await admin.write("moderation.hide", { ...content, rule: "illegal", reason: "Abuso", withholdNotice: true });
  const repeated = [founded, ...more];
  await admin.write("reports.close", { ...content, state: "hidden", reports: repeated, reason: "Comunicado" });
  await as({ ...reader, uid: "owner" }).write("ads.delete", { id: "ad" });
  expect(await persistence.read("ad", "ad")).toBeNull();
  const storedReports = async () => (await persistence.page({ kind: "audit", namespace: "content_report" })).items.length;
  await persistence.expireAudits(now + 180 * day - 1);
  expect(await storedReports()).toBeGreaterThan(0);
  await persistence.expireAudits(now + 180 * day);
  expect(await storedReports()).toBe(0);
  await persistence.expireAudits(now + 184 * day - 1);
  expect(await isPreserved(database, "ads/photo.png")).toBe(true);
  await persistence.expireAudits(now + 184 * day);
  expect(await copies()).toEqual([]);
});

test("keeping content on the site spares the copy whenever the administrator could no longer see what was reported (TDM-049 v1)", async () => {
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase(), observe: () => undefined });
  const database = await classifiedsDatabase();
  const ad = (path: string, publicationState = "published") => ({ kind: "ad" as const, id: publicationState === "published" ? "ad" : "draft", body: { userId: "owner", advertiserProfileId: "profile", title: "Anúncio", text: "Texto", slug: "anuncio", categoryId: "category", subcategoryId: "subcategory", status: "active", publicationState, createdAt: now, images: [{ id: "photo", path, order: 0 }] } });
  const { visitor, admin } = await compose();
  const report = async (target: { kind: "ad" | "business"; id: string }) => {
    const submissionId = crypto.randomUUID();
    await visitor.write("reports.submitAnonymous", { submissionId, ...target, category: "child_safety", text: "Foto de criança" });
    return submissionId;
  };
  const queue = async () => (await admin.read("reports.open", null) as (Queue[number] & { changed?: true })[])[0]!;
  const keep = (target: { kind: "ad" | "business"; id: string }, id: string) => admin.write("reports.close", { ...target, state: "visible", reports: [id], reason: "Nada encontrado" });
  const target = { kind: "ad" as const, id: "ad" };
  await save(profile(), category("category"), subcategory, ad("ads/first.png"), ad("ads/draft.png", "pending"));

  const swapped = await report(target);
  expect((await queue()).changed).toBeUndefined();
  await save(ad("ads/second.png"));
  expect((await queue()).changed).toBe(true);
  await keep(target, swapped);
  expect(await isPreserved(database, "ads/first.png")).toBe(true);

  const catalog = { kind: "catalog" as const, id: "profile", body: { revision: 1, items: [{ id: "item", name: "Oferta", description: "", visible: true, price: { mode: "on_request" } }] } };
  await save(catalog);
  const disabled = await report(content);
  await save({ ...catalog, body: { ...catalog.body, withdrawn: true } });
  expect((await queue()).changed).toBe(true);
  await keep(content, disabled);
  expect((await persistence.read("audit", disabled, "content_preserved"))?.body.expiresAt).toBe(now + 184 * day);

  const restored = await report(content);
  await admin.write("moderation.hide", { ...content, rule: "illegal", reason: "Cautela", withholdNotice: true });
  await admin.write("moderation.restore", { ...content, reason: "Nada encontrado" });
  expect((await queue()).changed).toBeUndefined();
  await keep(content, restored);
  expect(await persistence.read("audit", restored, "content_preserved")).toBeNull();

  const unseen = Array.from({ length: 27 }, (_, n) => {
    const { body } = ad(`ads/unseen-${n}.png`);
    return { kind: "ad" as const, id: `unseen-${n}`, body: { ...body, createdAt: now + 1 + n, ...(n === 0 ? { status: "paused" } : { moderation: { rule: "other", reason: "Oculto", hiddenAt: now, hiddenBy: "admin" } }) } };
  });
  await save(...unseen.slice(0, 14));
  await save(...unseen.slice(14));
  const crowded = await report(content);
  expect((await persistence.read("audit", crowded, "content_preserved"))?.body.photos).toEqual(["profile-photos/profile/photo.jpg", "ads/second.png"]);
  expect((await queue()).changed).toBeUndefined();
  await keep(content, crowded);

  const elsewhere = await report(content);
  expect(await isPreserved(database, "ads/draft.png")).toBe(false);
  await admin.write("moderation.hide", { ...target, rule: "illegal", reason: "Abuso", withholdNotice: true });
  await keep(content, elsewhere);
  expect(await isPreserved(database, "ads/second.png")).toBe(true);
  expect(await preservedPhotos(database, ["ads/second.png", "ads/draft.png", "ads/second.png"])).toEqual(new Set(["ads/second.png"]));
  await persistence.expireAudits(now + 184 * day);
  expect(await isPreserved(database, "ads/second.png")).toBe(false);
});

test("photos that a report took off the site stay in the copy of a later child abuse report", async () => {
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase(), observe: () => undefined });
  const database = await classifiedsDatabase();
  const { reader: person, admin, runAfter } = await compose();
  await save(profile(), category("category"), subcategory, { kind: "ad", id: "ad", body: { userId: "owner", advertiserProfileId: "profile", title: "Anúncio", text: "Texto", slug: "anuncio", categoryId: "category", subcategoryId: "subcategory", status: "active", publicationState: "published", createdAt: now, images: [{ id: "photo", path: "ads/photo.png", order: 0 }] } });
  await person.write("reports.submitIdentified", { submissionId: crypto.randomUUID(), ...content, category: "intimate", name: "Ana", text: "Sou eu na foto", photos: ["ads/photo.png"] });
  expect(await runAfter(105)).toBe(1);
  const submissionId = crypto.randomUUID();
  await person.write("reports.submitIdentified", { submissionId, ...content, category: "child_safety", name: "Ana", text: "Foto de criança" });
  expect((await persistence.read("audit", submissionId, "content_preserved"))?.body).toMatchObject({ ads: [{ id: "ad" }], photos: ["profile-photos/profile/photo.jpg", "ads/photo.png"] });
  expect(await isPreserved(database, "ads/photo.png")).toBe(true);
  const group = (await admin.read("reports.open", null) as (Queue[number] & { changed?: true })[])[0]!;
  expect(group.changed).toBeUndefined();
});

test("a report about an Anúncio keeps what its page shows, the advertiser included, and a new photo of theirs counts as a change", async () => {
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase(), observe: () => undefined });
  const database = await classifiedsDatabase();
  const { visitor, admin } = await compose();
  const target = { kind: "ad" as const, id: "ad" };
  const shown = profile();
  const ad = (stored: object) => ({ kind: "ad" as const, id: "ad", body: { userId: "owner", advertiserProfileId: "profile", title: "Anúncio", text: "Texto", slug: "anuncio", categoryId: "category", subcategoryId: "subcategory", status: "active", publicationState: "published", createdAt: now, images: [{ id: "upload", path: "ads/upload.png", order: 0, pending: true }], ...stored } });
  const reserved = { pendingImageUploadReservations: [{ path: "ads/reserved.png", expiresAt: now + day }] };
  await save(shown, category("category"), subcategory, ad(reserved));
  const submissionId = crypto.randomUUID();
  await visitor.write("reports.submitAnonymous", { submissionId, ...target, category: "child_safety", text: "Foto do anunciante" });
  const copy = (await persistence.read("audit", submissionId, "content_preserved"))!;
  expect(copy.body).toMatchObject({ advertiser: { title: "Negócio", photoPath: "profile-photos/profile/photo.jpg" }, photos: ["profile-photos/profile/photo.jpg"] });
  expect(copy.body.content).toMatchObject({ title: "Anúncio", images: [] });
  expect(copy.body.ownerId).toBe("owner");
  expect(JSON.stringify(copy.body)).not.toContain("ads/reserved.png");
  const changed = async () => (await admin.read("reports.open", null) as (Queue[number] & { changed?: true })[])[0]!.changed;
  expect(await changed()).toBeUndefined();
  await save(ad({ pendingImageCleanupPaths: ["ads/old.png"], revision: 9 }));
  expect(await changed()).toBeUndefined();
  await save(ad({ deleting: true }));
  expect(await changed()).toBe(true);
  await save(ad({}));
  expect(await changed()).toBeUndefined();
  await save({ ...shown, body: { ...shown.body, photoPath: "profile-photos/profile/other.jpg" } });
  expect(await changed()).toBe(true);
  await admin.write("reports.close", { ...target, state: "visible", reports: [submissionId], reason: "Nada encontrado" });
  expect(await isPreserved(database, "profile-photos/profile/photo.jpg")).toBe(true);
});
