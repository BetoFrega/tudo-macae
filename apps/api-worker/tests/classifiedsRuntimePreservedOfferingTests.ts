import { expect, test } from "vitest";
import { createClassifiedsPersistence } from "../classifieds";
import { compose, content, day, type Queue } from "./contentReportHarness";
import { now, profile, category, subcategory, save, classifiedsDatabase } from "./classifiedsRuntimeHarness";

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
  await save(profile(), category("category"), subcategory);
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

test("offerings that leave the site with the last active area count as a change, although the advertiser page still answers", async () => {
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase(), observe: () => undefined });
  const { visitor, admin } = await compose();
  const active = category("category");
  await save(profile(), active, subcategory, { kind: "catalog", id: "profile", body: { enabled: true, revision: 1, items: [{ id: "item", name: "Oferta", description: "", visible: true, price: { mode: "on_request" } }] } });
  const report = async () => {
    const submissionId = crypto.randomUUID();
    await visitor.write("reports.submitAnonymous", { submissionId, ...content, category: "child_safety", text: "Oferta com criança" });
    return submissionId;
  };
  const group = async () => (await admin.read("reports.open", null) as (Queue[number] & { changed?: true })[])[0]!;
  const keep = (id: string) => admin.write("reports.close", { ...content, state: "visible", reports: [id], reason: "Nada encontrado" });
  const unavailable = await report();
  expect((await group()).changed).toBeUndefined();
  await save({ ...active, body: { ...active.body, isActive: false } });
  expect(await visitor.read("business.read", { id: content.id })).toBeNull();
  expect(await visitor.read("profiles.public", { id: content.id })).toMatchObject({ title: "Negócio" });
  expect(await group()).toMatchObject({ state: "visible", changed: true });
  await keep(unavailable);
  expect((await persistence.read("audit", unavailable, "content_preserved"))?.body).toMatchObject({ expiresAt: now + 184 * day, catalog: { items: [{ name: "Oferta" }] } });

  await save(active);
  const shown = await report();
  await keep(shown);
  expect(await persistence.read("audit", shown, "content_preserved")).toBeNull();
});

test("ads stored near the record limit cannot make a report or its decision fail, and what was left unread keeps the copy", async () => {
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase(), observe: () => undefined });
  const { visitor, admin } = await compose();
  await save(profile(), category("category"), subcategory);
  for (let n = 0; n < 5; n += 1) await save({ kind: "ad", id: `ad-${n}`, body: { userId: "owner", advertiserProfileId: "profile", title: "Anúncio", text: "Texto", slug: "anuncio", categoryId: "category", subcategoryId: "subcategory", status: "active", publicationState: "published", createdAt: now - n, images: [{ id: "photo", path: `ads/${n}.png`, order: 0, description: "d".repeat(850_000) }] } });
  const submissionId = crypto.randomUUID();
  await visitor.write("reports.submitAnonymous", { submissionId, ...content, category: "child_safety", text: "Foto de criança" });
  expect((await persistence.read("audit", submissionId, "content_preserved"))?.body).toMatchObject({ partial: true, photos: ["profile-photos/profile/photo.jpg", ...[0, 1, 2, 3, 4].map(n => `ads/${n}.png`)] });
  await admin.write("reports.close", { ...content, state: "visible", reports: [submissionId], reason: "Nada encontrado" });
  expect((await persistence.read("audit", submissionId, "content_preserved"))?.body.expiresAt).toBe(now + 184 * day);
});

test("the release of the offerings decides whether they are copied and whether they are still shown, and keeps the copy when it is unknown", async () => {
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase(), observe: () => undefined });
  let decision: "enabled" | "disabled" | "unavailable" = "enabled";
  const { visitor, admin } = await compose({ reportsReleased: async () => true, admitReport: async () => true, offeringFlag: async () => decision });
  await save(profile(), category("category"), subcategory, { kind: "catalog", id: "profile", body: { enabled: true, revision: 1, items: [{ id: "item", name: "Oferta", description: "", visible: true, price: { mode: "on_request" } }] } });
  const copyAfter = async (reported: typeof decision, closed: typeof decision) => {
    const submissionId = crypto.randomUUID();
    decision = reported;
    await visitor.write("reports.submitAnonymous", { submissionId, ...content, category: "child_safety", text: "Oferta com criança" });
    const copied = "catalog" in (await persistence.read("audit", submissionId, "content_preserved"))!.body;
    decision = closed;
    await admin.write("reports.close", { ...content, state: "visible", reports: [submissionId], reason: "Nada encontrado" });
    return { copied, kept: await persistence.read("audit", submissionId, "content_preserved") !== null };
  };
  expect(await copyAfter("enabled", "enabled")).toEqual({ copied: true, kept: false });
  expect(await copyAfter("enabled", "disabled")).toEqual({ copied: true, kept: true });
  expect(await copyAfter("enabled", "unavailable")).toEqual({ copied: true, kept: true });
  expect(await copyAfter("unavailable", "disabled")).toEqual({ copied: true, kept: true });
  expect(await copyAfter("disabled", "disabled")).toEqual({ copied: false, kept: false });
});

test("ads hidden as a precaution never take the room of a public photo, and theirs are kept too", async () => {
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase(), observe: () => undefined });
  const { visitor } = await compose();
  await save(profile(), category("category"), subcategory);
  const ad = (id: string, createdAt: number, extra: object = {}, description = "") => save({ kind: "ad", id, body: { userId: "owner", advertiserProfileId: "profile", title: "Anúncio", text: "Texto", slug: "anuncio", categoryId: "category", subcategoryId: "subcategory", status: "active", publicationState: "published", createdAt, images: [{ id: "photo", path: `ads/${id}.png`, order: 0, description }, { id: "upload", path: `ads/${id}-upload.png`, order: 1, pending: true }], ...extra } });
  for (let n = 0; n < 3; n += 1) await ad(`hidden-${n}`, now - n, { moderation: { rule: "adult", reason: "Cautela", hiddenAt: now, preventive: true } }, "d".repeat(850_000));
  await ad("public", now - 10);
  const submissionId = crypto.randomUUID();
  await visitor.write("reports.submitAnonymous", { submissionId, ...content, category: "child_safety", text: "Foto de criança" });
  const copy = (await persistence.read("audit", submissionId, "content_preserved"))!.body;
  expect(copy).toMatchObject({ partial: true, photos: ["profile-photos/profile/photo.jpg", "ads/hidden-0.png", "ads/hidden-1.png", "ads/hidden-2.png", "ads/public.png"] });
});
