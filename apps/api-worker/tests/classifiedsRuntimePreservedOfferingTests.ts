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
  expect((await persistence.read("audit", submissionId, "content_preserved"))?.body).toMatchObject({ partial: true, photos: ["profile-photos/profile/photo.jpg", "ads/0.png", "ads/1.png", "ads/2.png"] });
  await admin.write("reports.close", { ...content, state: "visible", reports: [submissionId], reason: "Nada encontrado" });
  expect((await persistence.read("audit", submissionId, "content_preserved"))?.body.expiresAt).toBe(now + 184 * day);
});
