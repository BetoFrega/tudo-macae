import { expect, test } from "vitest";
import { runClassifiedsMaintenance } from "../lib/classifiedsMaintenance";
import { createProductionClassifiedsDependencies } from "../production";
import { call, capability, category, classifiedsDatabase, now, ownerActor, profile, save } from "./classifiedsRuntimeHarness";

const business = (id: string) => ({ ...profile(id), body: { ...profile(id).body, identityType: "business" } });
const owner = { actor: ownerActor };
const rows = async () => (await (await classifiedsDatabase()).prepare("SELECT profile_id, text, closed_at FROM classifieds_business_type_requests ORDER BY profile_id").all()).results;

test("keeps one request per page in D1 for an administrator to answer, and deletes it with the page (TDM-081 v1)", async () => {
  expect((await call({ action: "importRecords", records: [category("category"), business("barco"), business("doces")] })).error).toBeUndefined();

  expect((await capability("businessTypeRequests.request", { id: "barco", text: "passeio" }, { actor: { ...ownerActor, uid: "paulo" } })).error).toBe("AdvertiserProfileAccessError");
  expect((await capability("businessTypeRequests.request", { id: "barco", text: "passeio de barco" }, owner)).error).toBeUndefined();
  expect((await capability("businessTypeRequests.pending", null, owner)).error).toBe("AdvertiserProfileAccessError");
  expect((await capability("businessTypeRequests.pending", null)).value).toMatchObject([{ businessId: "barco", businessName: "Negócio", text: "passeio de barco", requestedAt: now }]);

  expect((await capability("businessTypeRequests.close", { id: "barco" }, owner)).error).toBe("AdvertiserProfileAccessError");
  expect((await capability("businessTypeRequests.close", { id: "barco" })).error).toBeUndefined();
  expect((await capability("businessTypeRequests.pending", null)).value).toEqual([]);
  // Asking again reopens the request.
  await capability("businessTypeRequests.request", { id: "barco", text: "escuna" }, owner);
  await capability("businessTypeRequests.request", { id: "doces", text: "trufas" }, owner);
  expect(await rows()).toEqual([{ profile_id: "barco", text: "escuna", closed_at: null }, { profile_id: "doces", text: "trufas", closed_at: null }]);

  expect((await call({ action: "transaction", remove: [{ kind: "profile", id: "barco" }] })).error).toBeUndefined();
  expect(await rows()).toEqual([{ profile_id: "doces", text: "trufas", closed_at: null }]);
});

test("e-mails each administrator about a request that waits, without markup from the person (TDM-081 v1, TDM-087 v1)", async () => {
  expect((await call({ action: "importRecords", records: [category("category"), business("barco")] })).error).toBeUndefined();

  const sent = await capability("businessTypeRequests.request", { id: "barco", text: "passeio <b>" }, { ...owner, captureMail: true });

  expect(sent.value).toMatchObject([{ to: "admin@site.test", subject: "Pedido de tipo novo: passeio <b>", html: expect.stringContaining("passeio &lt;b&gt;") }]);
  expect(sent.value).toMatchObject([{ text: expect.stringContaining("https://site.test/admin/categorias") }]);
});

test("e-mails once while the request waits, and hides a page sent to the trash (TDM-081 v1, TDM-087 v1)", async () => {
  expect((await call({ action: "importRecords", records: [category("category"), business("barco")] })).error).toBeUndefined();
  const ask = async (text: string) => (await capability("businessTypeRequests.request", { id: "barco", text }, { ...owner, captureMail: true })).value;

  expect(await ask("passeio")).toHaveLength(1);
  expect(await ask("escuna")).toEqual([]);
  await capability("businessTypeRequests.close", { id: "barco" });
  expect(await ask("lancha")).toHaveLength(1);

  await save({ ...business("barco"), body: { ...business("barco").body, trashedAt: now } });
  expect((await capability("businessTypeRequests.pending", null)).value).toEqual([]);
});

test("an administrator's answer creates the type, moves the page and e-mails the owner (TDM-081 v1)", async () => {
  expect((await call({ action: "importRecords", records: [category("category"), business("barco")] })).error).toBeUndefined();
  await capability("businessTypeRequests.request", { id: "barco", text: "passeio de barco" }, owner);
  const decision = { kind: "create", categoryId: "category", name: "Passeio de barco" };

  expect((await capability("businessTypeRequests.decide", { id: "barco", requestedAt: now, decision }, owner)).error).toBe("AdvertiserProfileAccessError");
  const answer = await capability("businessTypeRequests.decide", { id: "barco", requestedAt: now, decision });
  expect(answer.error, answer.message).toBeUndefined();

  expect(answer.value).toMatchObject({ previous: [{ subcategoryId: "subcategory" }], current: [{ categoryId: "category", subcategoryId: expect.any(String) }] });
  expect((await capability("businessTypeRequests.pending", null)).value).toEqual([]);
  expect((await capability("categories.catalog", null)).value).toEqual(expect.arrayContaining([expect.objectContaining({ id: "category", subcategories: expect.arrayContaining([expect.objectContaining({ name: "Passeio de barco" })]) })]));
});

test("an existing type keeps the requested word and the owner's e-mail says why (TDM-077 v1, TDM-089 v1)", async () => {
  expect((await call({ action: "importRecords", records: [category("category"), business("barco")] })).error).toBeUndefined();
  await capability("businessTypeRequests.request", { id: "barco", text: "passeio de barco" }, owner);
  const decision = { kind: "existing", categoryId: "category", subcategoryId: "tours", keepName: true };
  await call({ action: "importRecords", records: [{ kind: "subcategory", id: "tours", namespace: "category", body: { name: "Passeios", slug: "passeios", order: 1, isActive: true, categoryId: "category" } }] });

  const mails = await capability("businessTypeRequests.decide", { id: "barco", requestedAt: now, decision }, { captureMail: true });

  expect(mails.value, mails.message).toEqual([expect.objectContaining({ to: "owner@site.test", text: expect.stringContaining("Passeios") })]);
  expect((await capability("categories.catalog", null)).value).toEqual(expect.arrayContaining([expect.objectContaining({ subcategories: expect.arrayContaining([expect.objectContaining({ name: "Passeios", otherNames: ["passeio de barco"] })]) })]));
});

test("keeps both words when two answers give one type another name at once", async () => {
  expect((await call({ action: "importRecords", records: [category("category"), business("barco"), business("doces"), { kind: "subcategory", id: "tours", namespace: "category", body: { name: "Passeios", slug: "passeios", order: 1, isActive: true, categoryId: "category" } }] })).error).toBeUndefined();
  const decision = { kind: "existing", categoryId: "category", subcategoryId: "tours", keepName: true };
  await capability("businessTypeRequests.request", { id: "barco", text: "escuna" }, owner);
  await capability("businessTypeRequests.request", { id: "doces", text: "lancha" }, owner);

  await Promise.all(["barco", "doces"].map(id => capability("businessTypeRequests.decide", { id, requestedAt: now, decision })));

  const catalog = JSON.stringify((await capability("categories.catalog", null)).value);
  expect(catalog).toContain("escuna");
  expect(catalog).toContain("lancha");
});

test("creates the type of an unrelated request in D1 on the owner's own request and e-mails them (TDM-075 v2, TDM-089 v2, TDM-092 v1)", async () => {
  expect((await call({ action: "importRecords", records: [category("category"), business("barco"), { kind: "subcategory", id: "cakes", namespace: "category", body: { name: "Bolos", slug: "bolos", order: 1, isActive: true, categoryId: "category" } }] })).error).toBeUndefined();
  const modelAnswers = [
    { match: { probabilities: { t0: 0.1, none: 0.9 } }, category: { probabilities: { c0: 0.9, none: 0.1 } } },
    { same: { noul: 0.05 }, forbidden: { noul: 0 }, specific: { noul: 0 }, badName: { noul: 0 } },
  ];

  const mails = await capability("businessTypeRequests.request", { id: "barco", text: "passeio de barco" }, { ...owner, captureMail: true, modelAnswers });

  expect(mails.value, mails.message).toEqual([expect.objectContaining({ to: "owner@site.test", text: expect.stringContaining("passeio de barco") })]);
  expect((await capability("businessTypeRequests.pending", null)).value).toEqual([]);
  expect((await capability("categories.catalog", null)).value).toEqual(expect.arrayContaining([expect.objectContaining({ id: "category", subcategories: expect.arrayContaining([expect.objectContaining({ name: "passeio de barco" })]) })]));

  const history = async () => (await (await classifiedsDatabase()).prepare("SELECT event, answered_by, created_type, previous_areas FROM classifieds_business_type_answers ORDER BY rowid").all()).results;
  expect(await history()).toEqual([
    { event: "creating", answered_by: "site", created_type: null, previous_areas: null },
    { event: "created", answered_by: "site", created_type: 1, previous_areas: null },
    { event: "answered", answered_by: "site", created_type: 1, previous_areas: expect.stringContaining("subcategory") },
  ]);
  // The page had its one type: the same answers now leave the request to an administrator.
  const again = await capability("businessTypeRequests.request", { id: "barco", text: "afinação de piano" }, { ...owner, captureMail: true, modelAnswers });
  expect(again.value, again.message).toEqual([expect.objectContaining({ to: "admin@site.test" })]);
  expect((await capability("businessTypeRequests.pending", null)).value).toMatchObject([{ text: "afinação de piano" }]);

  // A claim given up, beside the one that created the type (TDM-099 v1).
  await (await classifiedsDatabase()).prepare("INSERT INTO classifieds_business_type_answers (profile_id, requested_at, event, at) VALUES ('barco', 1, 'creating', ?1), ('barco', 1, 'failed', ?1)").bind(now).run();
  const yearLater = new Date(now);
  yearLater.setUTCFullYear(yearLater.getUTCFullYear() + 1);
  const env = { CLASSIFIEDS_DB: await classifiedsDatabase() } as unknown as Env;
  const maintain = (at: number) => runClassifiedsMaintenance({ ...createProductionClassifiedsDependencies(env), classifiedsPhotos: undefined, administratorDigest: undefined, classifiedsBusinessClaimReminders: undefined }, env, at);
  await maintain(yearLater.getTime());
  expect(await history()).toHaveLength(5);
  await maintain(yearLater.getTime() + 86_400_000);
  expect(await history()).toEqual([{ event: "creating", answered_by: "site", created_type: null, previous_areas: null }]);

  expect((await call({ action: "transaction", remove: [{ kind: "profile", id: "barco" }] })).error).toBeUndefined();
  expect(await history()).toEqual([]);
});
