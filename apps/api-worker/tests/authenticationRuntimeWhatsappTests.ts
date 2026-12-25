import { createHmac } from "node:crypto";
import { expect, test } from "vitest";
import z from "zod";
import { createClassifiedsClient } from "@tudomacae/classifieds-client/client";
import type { WhatsappClaimView } from "@tudomacae/advertiser-identity/businessClaimWhatsapp";
import type { Miniflare } from "miniflare";
import { authenticationDatabase, classifiedsDatabase, emails, start } from "./authenticationRuntimeHarness";

const origin = "http://authentication.test";
const webhook = `${origin}/api/whatsapp/webhook`;
const receiverId = "100000000000001";

function classifiedsClient(worker: Miniflare) {
  return createClassifiedsClient({ origin, publicOrigin: origin, allowLocal: true, request: async (input, options) => {
    const result = await worker.dispatchFetch(String(input), { method: options?.method, headers: Object.fromEntries(new Headers(options?.headers).entries()), ...(typeof options?.body === "string" ? { body: options.body } : {}) });
    return new Response(await result.text(), { status: result.status, headers: Object.fromEntries(result.headers.entries()) });
  } });
}

async function verifiedAccount(worker: Miniflare, email: string) {
  const created = await worker.dispatchFetch(`${origin}/api/auth/sign-up/email`, { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify({ email, password: "abc123" }) });
  const uid = z.object({ user: z.object({ id: z.string() }) }).parse(await created.json()).user.id;
  await (await authenticationDatabase()).prepare("UPDATE user SET emailVerified=1 WHERE id=?").bind(uid).run();
  const cookie = created.headers.getSetCookie().find(item => item.startsWith("session="))!.split(";")[0]!;
  return { uid, credential: { session: decodeURIComponent(cookie.slice("session=".length)) } };
}

/** One Área and a claimable Negócio per given number, as the imported catalog stores them. */
async function publish(...businesses: Array<{ id: string; number: string }>) {
  const records = await classifiedsDatabase();
  const insert = (kind: string, namespace: string, id: string, body: object) =>
    records.prepare("INSERT INTO classifieds_records (kind,namespace,id,body,version) VALUES (?,?,?,?,'1')").bind(kind, namespace, id, JSON.stringify(body)).run();
  await insert("category", "", "category", { name: "Serviços", slug: "servicos", order: 1, isActive: true });
  await insert("subcategory", "category", "subcategory", { name: "Pintura", slug: "pintura", order: 1, isActive: true, categoryId: "category" });
  for (const { id, number } of businesses) {
    await insert("profile", "", id, {
      title: `Negócio ${id}`, description: "", claimable: true, source: { url: "https://source.test/", checkedAt: 1 }, identityType: "business", createdAt: 1,
      contacts: [{ number, isWhatsapp: true }], activityAreas: [{ categoryId: "category", subcategoryId: "subcategory" }],
    });
    await records.prepare("INSERT OR IGNORE INTO classifieds_contacts (contact, profile_id) VALUES (?,?)").bind(number.replace(/\D/gu, ""), id).run();
  }
}

type Message = { from?: string; type?: string; text?: string };
const delivery = (messages: Message[], phoneNumberId = receiverId, field = "messages") => JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "account", changes: [{ field, value: {
  messaging_product: "whatsapp", metadata: { display_phone_number: "552231880088", phone_number_id: phoneNumberId },
  messages: messages.map(({ text, type = "text", ...message }) => ({ id: "wamid.1", timestamp: "1", type, ...message, ...(text === undefined ? {} : { text: { body: text } }) })),
} }] }] });
const sign = (body: string, secret = "disposable-whatsapp-app-secret") => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
async function deliver(worker: Miniflare, body: string, signature: string | null = sign(body)) {
  return (await worker.dispatchFetch(webhook, { method: "POST", headers: { "content-type": "application/json", ...(signature ? { "x-hub-signature-256": signature } : {}) }, body })).status;
}

function messageOf(view: WhatsappClaimView) {
  if (view.request?.status !== "waiting") throw new Error("No open request");
  return view.request.message;
}

test("Meta registers the webhook only with our token", async () => {
  const worker = await start();
  const register = (token: string) => worker.dispatchFetch(`${webhook}?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=1158201444`);

  const admitted = await register("disposable-whatsapp-verify-token");
  expect([admitted.status, await admitted.text()]).toEqual([200, "1158201444"]);
  const refused = await register("wrong");
  expect([refused.status, await refused.text()]).toEqual([403, ""]);
});

test("only a genuine message from the published WhatsApp to our number transfers the page, once", async () => {
  const worker = await start();
  const client = classifiedsClient(worker);
  await publish({ id: "padaria", number: "(22) 99999-0000" });
  const owner = await verifiedAccount(worker, "dona@example.com");
  const reference = { businessId: "padaria" };

  const started = await client.write<WhatsappClaimView & { receiver: string }>("claims.whatsapp.start", reference, owner.credential);
  expect(started).toMatchObject({ receiver: "552231880088", numbers: ["(22) 99999-0000"], owner: false });
  const text = messageOf(started);
  const genuine = delivery([{ from: "5522999990000", text }]);
  const untouched = async () => expect(await client.read("claims.whatsapp", reference, owner.credential)).toEqual(started);

  expect(await deliver(worker, genuine, null)).toBe(401);
  expect(await deliver(worker, genuine, sign(genuine, "another-secret"))).toBe(401);
  expect(await deliver(worker, `${genuine} `, sign(genuine))).toBe(401);
  await untouched();
  expect(await deliver(worker, delivery([{ from: "5522999990000", text }], "200000000000002"))).toBe(200);
  expect(await deliver(worker, delivery([{ from: "5522999990000", text }], receiverId, "smb_message_echoes"))).toBe(200);
  expect(await deliver(worker, delivery([{ from: "5522999990000", type: "image" }, { from: "5522999990000", text: "Bom dia!" }]))).toBe(200);
  await untouched();

  // Meta omits the phone of a sender it knows only by a username.
  expect(await deliver(worker, delivery([{ text }]))).toBe(200);
  expect(await client.read("claims.whatsapp", reference, owner.credential)).toMatchObject({ request: { status: "waiting", problem: "unidentified_sender" } });

  // The account that registered before the ninth digit still reaches us with eight.
  expect(await deliver(worker, delivery([{ from: "552299990000", text }]))).toBe(200);
  expect(await deliver(worker, genuine)).toBe(200);

  expect(await client.read("claims.whatsapp", reference, owner.credential)).toMatchObject({ owner: true, request: null });
  expect(await client.read<Array<{ id: string }>>("profiles.mine", null, owner.credential)).toEqual([expect.objectContaining({ id: "padaria", userId: owner.uid })]);
  expect(await client.read("business.read", { id: "padaria" }, {})).not.toHaveProperty("isClaimable");
  const records = await classifiedsDatabase();
  const audits = await records.prepare("SELECT body FROM classifieds_records WHERE namespace='business_claim_review'").all<{ body: string }>();
  expect(audits.results.map(row => JSON.parse(row.body))).toEqual([expect.objectContaining({ actorId: "whatsapp-confirmation", claimantId: owner.uid, outcome: "approved", verification: "published_whatsapp_message" })]);
  const stored = await records.prepare("SELECT COUNT(*) AS total FROM classifieds_records WHERE namespace='business_claim_whatsapp'").first<{ total: number }>();
  expect(stored?.total).toBe(0);
  expect(emails.filter(mail => mail.to === "dona@example.com" && mail.text.includes("Negócio padaria"))).toHaveLength(1);

  // A page taken this way can be contested, and the administrators see what the page published before.
  const other = await verifiedAccount(worker, "outra@example.com");
  expect(await client.read("claims.own", reference, other.credential)).toMatchObject({ contestable: true });
  const admin = await verifiedAccount(worker, "admin@example.com");
  await (await authenticationDatabase()).prepare("UPDATE user SET claims=? WHERE id=?").bind(JSON.stringify({ admin: true }), admin.uid).run();
  await client.write("claims.submit", { ...reference, responsibleName: "Bia", cnpj: "11.222.333/0001-81", operationId: "contest" }, other.credential);
  expect(await client.read("claims.pending", {}, admin.credential)).toEqual([expect.objectContaining({ contest: { ownerEmail: "dona@example.com", publishedPhones: ["(22) 99999-0000"] } })]);
  expect(await client.read("moderation.history", {}, admin.credential)).toMatchObject({ items: [{ operation: "claim_approved", actorId: "whatsapp-confirmation" }] });
});

test("a shared number and a request already under review keep the page as it is", async () => {
  const worker = await start();
  const client = classifiedsClient(worker);
  // The same line in two spellings.
  await publish({ id: "matriz", number: "22 98888-0000" }, { id: "filial", number: "552288880000" }, { id: "disputado", number: "22977770000" });
  const owner = await verifiedAccount(worker, "dona@example.com");
  const rival = await verifiedAccount(worker, "outra@example.com");

  expect(await client.write("claims.whatsapp.start", { businessId: "matriz" }, owner.credential)).toMatchObject({ request: { status: "suspended", reason: "shared_number" } });

  const contested = { businessId: "disputado" };
  const text = messageOf(await client.write<WhatsappClaimView>("claims.whatsapp.start", contested, owner.credential));
  const submitted = await client.write("claims.submit", { ...contested, responsibleName: "Bia", cnpj: "11.222.333/0001-81", operationId: "rival" }, rival.credential);
  expect(await deliver(worker, delivery([{ from: "5522977770000", text }]))).toBe(200);

  expect(await client.read("claims.whatsapp", contested, owner.credential)).toMatchObject({ owner: false, request: { status: "suspended", reason: "competing_claim" } });
  expect(await client.read("claims.own", contested, rival.credential)).toMatchObject({ claimable: true, claim: submitted });
});

test("an anonymous visitor, an unconfirmed e-mail and an administrator's review cannot use the WhatsApp proof", async () => {
  const worker = await start();
  const client = classifiedsClient(worker);
  await publish({ id: "padaria", number: "22999990000" });
  const reference = { businessId: "padaria" };
  const owner = await verifiedAccount(worker, "dona@example.com");
  const accounts = await authenticationDatabase();

  await expect(client.write("claims.whatsapp.start", reference, {})).rejects.toThrow();
  await accounts.prepare("UPDATE user SET emailVerified=0 WHERE id=?").bind(owner.uid).run();
  await expect(client.write("claims.whatsapp.start", reference, owner.credential)).rejects.toMatchObject({ outcome: "unverified_email" });

  await accounts.prepare("UPDATE user SET emailVerified=1, claims=? WHERE id=?").bind(JSON.stringify({ admin: true }), owner.uid).run();
  await client.write("claims.submit", { ...reference, responsibleName: "Ana", cnpj: "11.222.333/0001-81", operationId: "submit" }, owner.credential);
  const [pending] = await client.read<Array<{ revision: number; claims: Array<{ id: string }> }>>("claims.pending", {}, owner.credential);
  await expect(client.write("claims.review", { ...reference, claimId: pending!.claims[0]!.id, expectedRevision: pending!.revision, operationId: "review", outcome: "approved", verification: "published_whatsapp_message" }, owner.credential))
    .rejects.toMatchObject({ outcome: "validation" });
});
