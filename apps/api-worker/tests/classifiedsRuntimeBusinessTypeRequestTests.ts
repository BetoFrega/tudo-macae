import { expect, test } from "vitest";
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
