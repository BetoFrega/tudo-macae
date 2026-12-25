import { expect, test } from "vitest";
import { createClassifiedsPersistence } from "../classifieds";
import { isPhotoPreserved } from "../lib/db/classifiedsPreservedContent";
import { compose, content, day, reader, type Queue } from "./contentReportHarness";
import { now, profile, category, save, classifiedsDatabase } from "./classifiedsRuntimeHarness";

test("content reported for child abuse outlives its owner's deletion, for as long as the decision asks", async () => {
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
  await save(profile(), category("category"), ad, { kind: "catalog", id: "profile", body: { enabled: true, revision: 1, items: sourced } });
  for (let start = 0; start < longAds.length; start += 4) await save(...longAds.slice(start, start + 4));
  const fraud = await report(target, "fraud");
  expect(await copies()).toEqual([]);

  const unfounded = await report(target, "child_safety");
  expect(await isPhotoPreserved(database, "ads/photo.png")).toBe(true);
  await admin.write("reports.close", { ...target, state: "visible", reports: [fraud, unfounded], reason: "Nada encontrado" });
  expect(await copies()).toEqual([]);
  expect(await isPhotoPreserved(database, "ads/photo.png")).toBe(false);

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
  expect(await isPhotoPreserved(database, "ads/photo.png")).toBe(true);
  await persistence.expireAudits(now + 184 * day);
  expect(await copies()).toEqual([]);
});

test("keeping content on the site spares the copy whenever the administrator could no longer see what was reported", async () => {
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
  await save(profile(), category("category"), ad("ads/first.png"), ad("ads/draft.png", "pending"));

  const swapped = await report(target);
  expect((await queue()).changed).toBeUndefined();
  await save(ad("ads/second.png"));
  expect((await queue()).changed).toBe(true);
  await keep(target, swapped);
  expect(await isPhotoPreserved(database, "ads/first.png")).toBe(true);

  const catalog = { kind: "catalog" as const, id: "profile", body: { enabled: true, revision: 1, items: [{ id: "item", name: "Oferta", description: "", visible: true, price: { mode: "on_request" } }] } };
  await save(catalog);
  const disabled = await report(content);
  await save({ ...catalog, body: { ...catalog.body, enabled: false } });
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
  expect(await isPhotoPreserved(database, "ads/draft.png")).toBe(false);
  await admin.write("moderation.hide", { ...target, rule: "illegal", reason: "Abuso", withholdNotice: true });
  await keep(content, elsewhere);
  expect(await isPhotoPreserved(database, "ads/second.png")).toBe(true);
  await persistence.expireAudits(now + 184 * day);
  expect(await isPhotoPreserved(database, "ads/second.png")).toBe(false);
});

test("a report corrected to child abuse after the first one hid the Negócio keeps its ads", async () => {
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase(), observe: () => undefined });
  const { reader: person, admin, as } = await compose();
  await save(profile(), category("category"), { kind: "ad", id: "ad", body: { userId: "owner", advertiserProfileId: "profile", title: "Anúncio", text: "Texto", slug: "anuncio", categoryId: "category", subcategoryId: "subcategory", status: "active", publicationState: "published", createdAt: now, images: [{ id: "photo", path: "ads/photo.png", order: 0 }] } });
  const submit = async (category: string) => {
    const submissionId = crypto.randomUUID();
    await person.write("reports.submitIdentified", { submissionId, ...content, category, name: "Ana", text: "Foto de criança" });
    return submissionId;
  };
  await submit("intimate");
  const corrected = await submit("child_safety");
  expect((await persistence.read("audit", corrected, "content_preserved"))?.body).toMatchObject({ ads: [{ id: "ad" }], photos: ["profile-photos/profile/photo.jpg", "ads/photo.png"] });
  const queue = async () => (await admin.read("reports.open", null) as (Queue[number] & { changed?: true })[])[0]!;
  expect(await queue()).toMatchObject({ state: "hidden" });
  expect((await queue()).changed).toBeUndefined();
  await as({ ...reader, uid: "owner" }).write("ads.delete", { id: "ad" });
  expect((await queue()).changed).toBe(true);
});

test("a report about a Negócio keeps the ad that an earlier report hid as a precaution, whatever is decided about the Negócio meanwhile", async () => {
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase(), observe: () => undefined });
  const database = await classifiedsDatabase();
  const ad = (id: string) => ({ kind: "ad", id, body: { userId: "owner", advertiserProfileId: "profile", title: "Anúncio", text: "Texto", slug: "anuncio", categoryId: "category", subcategoryId: "subcategory", status: "active", publicationState: "published", createdAt: now, images: [{ id: "photo", path: `ads/${id}.png`, order: 0 }] } });
  const { reader: person, admin, as } = await compose();
  await save(profile(), category("category"), ad("precaution"), ad("decided"));
  await admin.write("moderation.hide", { kind: "ad", id: "decided", rule: "illegal", reason: "Abuso" });
  await person.write("reports.submitIdentified", { submissionId: crypto.randomUUID(), kind: "ad", id: "precaution", category: "intimate", name: "Ana", text: "Sou eu na foto" });
  const report = async () => {
    const submissionId = crypto.randomUUID();
    await person.write("reports.submitIdentified", { submissionId, ...content, category: "child_safety", name: "Ana", text: "Foto de criança" });
    return submissionId;
  };
  const keep = (id: string) => admin.write("reports.close", { ...content, state: "visible", reports: [id], reason: "Nada encontrado" });
  const submissionId = await report();
  expect((await persistence.read("audit", submissionId, "content_preserved"))?.body).toMatchObject({ ads: [{ id: "precaution", body: { text: "Texto" } }], photos: ["profile-photos/profile/photo.jpg", "ads/precaution.png"] });

  const changed = async () => (await admin.read("reports.open", null) as (Queue[number] & { changed?: true })[]).find(({ id }) => id === content.id)!.changed;
  expect(await changed()).toBe(true);
  await keep(submissionId);
  expect(await isPhotoPreserved(database, "ads/precaution.png")).toBe(true);
  await persistence.expireAudits(now + 184 * day);

  const restored = await report();
  await admin.write("moderation.restore", { kind: "ad", id: "precaution", reason: "A imagem não é íntima" });
  expect(await changed()).toBeUndefined();
  await keep(restored);
  expect(await isPhotoPreserved(database, "ads/precaution.png")).toBe(false);

  await report();
  await as({ ...reader, uid: "owner" }).write("ads.delete", { id: "precaution" });
  expect(await isPhotoPreserved(database, "ads/precaution.png")).toBe(true);
  expect(await changed()).toBe(true);
});

test("an ad hidden as a precaution takes no public ad out of the copy, and its return changes nothing", async () => {
  const database = await classifiedsDatabase();
  const ads = Array.from({ length: 31 }, (_, n) => ({ kind: "ad" as const, id: `ad-${n}`, body: { userId: "owner", advertiserProfileId: "profile", title: "Anúncio", text: "Texto", slug: "anuncio", categoryId: "category", subcategoryId: "subcategory", status: "active", publicationState: "published", createdAt: now + n, images: [{ id: "photo", path: `ads/${n}.png`, order: 0 }] } }));
  await save(profile(), category("category"));
  for (let start = 0; start < ads.length; start += 12) await save(...ads.slice(start, start + 12));
  const { reader: person, visitor, admin } = await compose();
  await person.write("reports.submitIdentified", { submissionId: crypto.randomUUID(), kind: "ad", id: "ad-30", category: "intimate", name: "Ana", text: "Sou eu na foto" });
  const submissionId = crypto.randomUUID();
  await visitor.write("reports.submitAnonymous", { submissionId, ...content, category: "child_safety", text: "Foto de criança" });
  for (const n of [0, 1, 29, 30]) expect(await isPhotoPreserved(database, `ads/${n}.png`), `ads/${n}.png`).toBe(true);
  const changed = async () => (await admin.read("reports.open", null) as (Queue[number] & { changed?: true })[]).find(({ id }) => id === content.id)!.changed;
  expect(await changed()).toBe(true);
  await admin.write("moderation.restore", { kind: "ad", id: "ad-30", reason: "A imagem não é íntima" });
  expect(await changed()).toBeUndefined();
  await admin.write("reports.close", { ...content, state: "visible", reports: [submissionId], reason: "Nada encontrado" });
  expect(await isPhotoPreserved(database, "ads/0.png")).toBe(false);
});

test("the copy holds only the offerings that the page shows, and only their changes count", async () => {
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase(), observe: () => undefined });
  const { visitor, admin } = await compose();
  const offering = (id: string, visible: boolean, name = id) => ({ id, name, description: "", visible, price: { mode: "on_request" } });
  const catalog = (enabled: boolean, ...items: object[]) => save({ kind: "catalog", id: "profile", body: { enabled, revision: 1, items } });
  const report = async () => {
    const submissionId = crypto.randomUUID();
    await visitor.write("reports.submitAnonymous", { submissionId, ...content, category: "child_safety", text: "Foto de criança" });
    return (await persistence.read("audit", submissionId, "content_preserved"))!;
  };
  const changed = async () => (await admin.read("reports.open", null) as (Queue[number] & { changed?: true })[])[0]!.changed;
  await save(profile(), category("category"));
  await catalog(false, offering("shown", true));
  const disabled = await report();
  expect(disabled.body).not.toHaveProperty("catalog");
  await admin.write("reports.close", { ...content, state: "visible", reports: [disabled.id], reason: "Nada encontrado" });

  await catalog(true, offering("shown", true), offering("draft", false));
  expect((await report()).body.catalog).toEqual({ items: [{ id: "shown", name: "shown", description: "", price: { mode: "on_request" } }] });
  await catalog(true, offering("shown", true), offering("draft", false, "Outro rascunho"));
  expect(await changed()).toBeUndefined();
  await catalog(true, offering("shown", true, "Outra oferta"), offering("draft", false));
  expect(await changed()).toBe(true);
});

test("a report about an Anúncio keeps what its page shows, the advertiser included, and a new photo of theirs counts as a change", async () => {
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase(), observe: () => undefined });
  const database = await classifiedsDatabase();
  const { visitor, admin } = await compose();
  const target = { kind: "ad" as const, id: "ad" };
  const shown = profile();
  const ad = (stored: object) => ({ kind: "ad" as const, id: "ad", body: { userId: "owner", advertiserProfileId: "profile", title: "Anúncio", text: "Texto", slug: "anuncio", categoryId: "category", subcategoryId: "subcategory", status: "active", publicationState: "published", createdAt: now, images: [{ id: "upload", path: "ads/upload.png", order: 0, pending: true }], ...stored } });
  const reserved = { pendingImageUploadReservations: [{ path: "ads/reserved.png", expiresAt: now + day }] };
  await save(shown, category("category"), ad(reserved));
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
  expect(await isPhotoPreserved(database, "profile-photos/profile/photo.jpg")).toBe(true);
});

test("a Negócio without an active activity area is still reported as on the site, because its advertiser page still shows it", async () => {
  const { visitor, admin } = await compose();
  const inactive = category("category");
  await save(profile(), { ...inactive, body: { ...inactive.body, isActive: false } });
  await visitor.write("reports.submitAnonymous", { submissionId: crypto.randomUUID(), ...content, category: "child_safety", text: "Foto de criança" });
  expect(await visitor.read("business.read", { id: content.id })).toBeNull();
  expect(await visitor.read("profiles.public", { id: content.id })).toMatchObject({ title: "Negócio", description: "Descrição", contacts: [{ number: "(22) 99999-9999" }] });
  const [group] = await admin.read("reports.open", null) as (Queue[number] & { changed?: true })[];
  expect(group).toMatchObject({ state: "visible" });
  expect(group!.changed).toBeUndefined();
});
