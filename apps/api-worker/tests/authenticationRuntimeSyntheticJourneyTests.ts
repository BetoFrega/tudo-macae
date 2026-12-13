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

  expect(await (await worker.getWorker()).scheduled({ scheduledTime: new Date() })).toMatchObject({ outcome: "ok" });

  const left = await records.prepare("SELECT kind,namespace FROM classifieds_records WHERE id IN (?,?) AND namespace<>'advertiser_profile_creation_operations'").bind(business.id, profileId).all();
  expect(left.results).toEqual([]);
  const users = await accounts.prepare("SELECT email FROM user WHERE id IN (?,?,?) ORDER BY email").bind(expired.uid, fresh.uid, person.uid).all<{ email: string }>();
  expect(users.results.map(row => row.email)).toEqual(["jornada+nova@tests.tudomacae.com.br", "pessoa@example.com"]);
});
