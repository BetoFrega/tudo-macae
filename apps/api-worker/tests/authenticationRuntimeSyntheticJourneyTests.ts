import { expect, test } from "vitest";
import z from "zod";
import { createClassifiedsClient } from "@tudomacae/classifieds-client/client";
import type { Miniflare } from "miniflare";
import { readInternalAccountIds } from "../lib/db/identityAccounts";
import { authenticationDatabase, classifiedsDatabase, start } from "./authenticationRuntimeHarness";

const origin = "http://authentication.test";
const journeyToken = "disposable-synthetic-journey-token";

async function signUp(worker: Miniflare, email: string) {
  const created = await worker.dispatchFetch(`${origin}/api/auth/sign-up/email`, { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify({ email, password: "abc123" }) });
  expect(created.status).toBe(200);
  const uid = z.object({ user: z.object({ id: z.string() }) }).parse(await created.json()).user.id;
  const cookie = created.headers.getSetCookie().find(item => item.startsWith("session="))!.split(";")[0]!;
  return { uid, credential: { session: decodeURIComponent(cookie.slice("session=".length)) } };
}

function classifiedsClient(worker: Miniflare) {
  return createClassifiedsClient({ origin, publicOrigin: origin, allowLocal: true, request: async (input, options) => {
    const result = await worker.dispatchFetch(String(input), { method: options?.method, headers: Object.fromEntries(new Headers(options?.headers).entries()), ...(typeof options?.body === "string" ? { body: options.body } : {}) });
    return new Response(await result.text(), { status: result.status, headers: Object.fromEntries(result.headers.entries()) });
  } });
}

const seed = (worker: Miniflare, authorization?: string) => worker.dispatchFetch(`${origin}/api/jornada/negocios`, { method: "POST", headers: authorization ? { authorization } : {} });

test("a production journey seeds a claimable Business with its token, and hourly maintenance deletes it and expired journey accounts", async () => {
  const worker = await start(true, true);
  const client = classifiedsClient(worker);
  const accounts = await authenticationDatabase();
  const records = await classifiedsDatabase();
  const admin = await signUp(worker, "admin@example.com");
  await accounts.prepare("UPDATE user SET claims=? WHERE id=?").bind(JSON.stringify({ admin: true }), admin.uid).run();
  const category = await client.write<{ record: { id: string } }>("categories.create", { name: "Serviços", isActive: true, idempotencyKey: "category" }, admin.credential);
  await client.write("subcategories.create", { categoryId: category.record.id, name: "Consultoria empresarial", isActive: true, idempotencyKey: "subcategory" }, admin.credential);

  expect((await seed(worker)).status).toBe(401);
  expect((await seed(worker, "Bearer wrong-token")).status).toBe(401);
  const seeded = await seed(worker, `Bearer ${journeyToken}`);
  expect(seeded.status).toBe(201);
  const business = z.object({ id: z.string(), title: z.string(), path: z.string(), expiresAt: z.number() }).parse(await seeded.json());
  expect(business.title).toMatch(/^Teste Jornada .+ \(não é um negócio real\)$/u);
  expect(await client.read("profiles.admin.get", { id: business.id }, admin.credential)).toMatchObject({ claimable: true, title: business.title });

  const expired = await signUp(worker, "jornada+antiga@tests.tudomacae.com.br");
  const profileId = await client.write<string>("profiles.create", { title: "Perfil da jornada", contacts: [], activityAreas: [], identityType: "personal", operationId: "journey-profile" }, expired.credential);
  const fresh = await signUp(worker, "jornada+nova@tests.tudomacae.com.br");
  const person = await signUp(worker, "pessoa@example.com");
  const internal = await readInternalAccountIds(accounts);
  expect([admin.uid, expired.uid, fresh.uid, person.uid].map(uid => internal.has(uid))).toEqual([true, true, true, false]);
  await accounts.prepare("UPDATE user SET createdAt=0 WHERE id IN (?,?)").bind(expired.uid, person.uid).run();
  await records.prepare("INSERT INTO classifieds_records (kind,namespace,id,body,version) VALUES ('operation','business_claims',?,'{\"revision\":1,\"claims\":[]}','1')").bind(business.id).run();
  await records.prepare("UPDATE classifieds_records SET body='{\"expiresAt\":0}' WHERE kind='operation' AND namespace='synthetic_journey' AND id=?").bind(business.id).run();
  await records.prepare("INSERT INTO classifieds_favorites (user_id, profile_id, created_at) VALUES (?, 'kept', 1), (?, 'kept', 1)").bind(expired.uid, person.uid).run();

  expect(await (await worker.getWorker()).scheduled({ scheduledTime: new Date() })).toMatchObject({ outcome: "ok" });

  const left = await records.prepare("SELECT kind,namespace FROM classifieds_records WHERE id IN (?,?) AND namespace<>'advertiser_profile_creation_operations'").bind(business.id, profileId).all();
  expect(left.results).toEqual([]);
  const users = await accounts.prepare("SELECT email FROM user WHERE id IN (?,?,?) ORDER BY email").bind(expired.uid, fresh.uid, person.uid).all<{ email: string }>();
  expect(users.results.map(row => row.email)).toEqual(["jornada+nova@tests.tudomacae.com.br", "pessoa@example.com"]);
  expect((await records.prepare("SELECT user_id FROM classifieds_favorites").all()).results).toEqual([{ user_id: person.uid }]);
});

const cleanUp = (worker: Miniflare, body: unknown, authorization = `Bearer ${journeyToken}`) =>
  worker.dispatchFetch(`${origin}/api/jornada/limpeza`, { method: "POST", headers: { authorization, "content-type": "application/json" }, body: JSON.stringify(body) });

test("a production journey's Businesses and Perfis stay out of the catalog, and its cleanup deletes only its own data", async () => {
  const worker = await start(true, true);
  const client = classifiedsClient(worker);
  const accounts = await authenticationDatabase();
  const records = await classifiedsDatabase();
  const admin = await signUp(worker, "admin@example.com");
  await accounts.prepare("UPDATE user SET claims=? WHERE id=?").bind(JSON.stringify({ admin: true }), admin.uid).run();
  const category = await client.write<{ record: { id: string } }>("categories.create", { name: "Serviços", isActive: true, idempotencyKey: "category" }, admin.credential);
  const subcategory = await client.write<{ record: { id: string } }>("subcategories.create", { categoryId: category.record.id, name: "Consultoria empresarial", isActive: true, idempotencyKey: "subcategory" }, admin.credential);
  const areas = [{ categoryId: category.record.id, subcategoryId: subcategory.record.id }];
  const profile = (title: string) => ({ title, contacts: [{ number: "2299999999", isWhatsapp: true }], activityAreas: areas, identityType: "personal", operationId: title });

  const business = z.object({ id: z.string() }).parse(await (await seed(worker, `Bearer ${journeyToken}`)).json());
  const journey = await signUp(worker, "jornada+1@tests.tudomacae.com.br");
  const journeyProfile = await client.write<string>("profiles.create", profile("Jornada de Teste"), journey.credential);
  // A run that stops before publishing leaves an unpublished Anúncio, which only its owner can see.
  await client.write("publications.save", { id: "journey-draft", title: "Teste Jornada", text: "Anúncio fictício do teste automático.", categoryId: category.record.id, subcategoryId: subcategory.record.id }, journey.credential);
  const person = await signUp(worker, "pessoa@example.com");
  const personProfile = await client.write<string>("profiles.create", profile("Pessoa Real"), person.credential);

  const marked = await records.prepare("SELECT id FROM classifieds_records WHERE kind='profile' AND json_extract(body,'$.testFixture')=1 ORDER BY id").all<{ id: string }>();
  expect(marked.results.map(row => row.id)).toEqual([business.id, journeyProfile].sort());
  const listed = z.object({ items: z.array(z.object({ id: z.string() })) }).parse(await client.read("business.list", {}));
  expect(listed.items.map(item => item.id)).toEqual([personProfile]);
  expect(z.array(z.object({ id: z.string() })).parse(await client.read("business.sitemap", null)).map(item => item.id)).toEqual([personProfile]);
  expect(await client.read("business.read", { id: business.id })).toMatchObject({ id: business.id, testFixture: true });

  expect((await cleanUp(worker, { businessId: business.id }, "Bearer wrong-token")).status).toBe(401);
  // Neither a real Business nor a real account can be named for deletion.
  expect(await (await cleanUp(worker, { businessId: personProfile, email: "pessoa@example.com" })).json()).toEqual({ business: "absent", account: "absent" });
  expect(await (await cleanUp(worker, { businessId: business.id, email: "jornada+1@tests.tudomacae.com.br" })).json()).toEqual({ business: "deleted", account: "deleted" });
  expect(await (await cleanUp(worker, { businessId: business.id, email: "jornada+1@tests.tudomacae.com.br" })).json()).toEqual({ business: "absent", account: "absent" });

  const left = await records.prepare("SELECT id FROM classifieds_records WHERE kind IN ('profile','ad','operation') AND id IN (?,?,?,'journey-draft') AND namespace<>'advertiser_profile_creation_operations'").bind(business.id, journeyProfile, personProfile).all<{ id: string }>();
  expect(left.results.map(row => row.id)).toEqual([personProfile]);
  const users = await accounts.prepare("SELECT email FROM user WHERE id IN (?,?)").bind(journey.uid, person.uid).all<{ email: string }>();
  expect(users.results.map(row => row.email)).toEqual(["pessoa@example.com"]);
});
