import { createHmac } from "node:crypto";
import { expect, test, vi } from "vitest";
import { whatsappClaimRetentionMs } from "@tudomacae/advertiser-identity/businessClaimWhatsapp";
import { createClassifiedsPersistence, createClassifiedsCapabilities } from "../classifieds";
import { createApiWorker } from "../index";
import { rejectRequest } from "../lib/apiRequestAdmission";
import { createClassifiedsWhatsappClaims } from "../lib/classifiedsWhatsappClaims";
import { purgeWhatsappClaimRequests, whatsappClaimNamespace } from "../lib/db/classifiedsWhatsappClaims";
import { releasedWhatsappReceiver, serveWhatsappWebhook } from "../lib/whatsappWebhook";
import { category, now, profile, save, ownerActor, classifiedsDatabase } from "./classifiedsRuntimeHarness";

const claimable = () => {
  const { userId: _, ...body } = profile("business").body;
  return { kind: "profile", id: "business", body: { ...body, claimable: true, source: { url: "https://source.test/business", checkedAt: now } } };
};

test("a contest is not counted as a page without WhatsApp", async () => {
  await save(profile("business"));
  const claims = createClassifiedsWhatsappClaims({ persistence: createClassifiedsPersistence({ database: await classifiedsDatabase() }), now: () => now, newId: () => "id", recordOfferEvent: () => {}, receiver: async () => "552231880088" });

  expect(await claims.reviewReason({ businessId: "business" }, { ...ownerActor, uid: "rival" })).toBeUndefined();
});

test("the hourly purge deletes unconfirmed requests before their 30th day, the oldest first, and tells what it left", async () => {
  await save(claimable(), category("category"), { kind: "subcategory", namespace: "category", id: "subcategory", body: { categoryId: "category", name: "Pintura", slug: "pintura", order: 1, isActive: true } });
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  const hour = 60 * 60 * 1000;
  const startAt = (uid: string, at: number) => createClassifiedsCapabilities({ persistence, correlationId: "claim", now: () => at, whatsappReceiver: async () => "552231880088", actor: { ...ownerActor, uid, email: `${uid}@example.test` } })
    .write("claims.whatsapp.start", { businessId: "business" });
  await startAt("second", now + 1);
  await startAt("first", now);
  await startAt("recent", now + hour);
  const claimants = async () => (await persistence.page({ kind: "operation", namespace: whatsappClaimNamespace })).items.map(item => item.body.claimantId);

  expect(await purgeWhatsappClaimRequests(persistence, now + whatsappClaimRetentionMs - 1)).toEqual({ purged: 0 });
  // A run was missed: this one starts an hour late and stops after one request.
  expect(await purgeWhatsappClaimRequests(persistence, now + whatsappClaimRetentionMs + hour, { size: 1, count: 1 })).toEqual({ purged: 1, oldestPendingHours: 29 * 24 });
  expect((await claimants()).sort()).toEqual(["recent", "second"]);
  expect(await purgeWhatsappClaimRequests(persistence, now + whatsappClaimRetentionMs + hour, { size: 1, count: 5 })).toEqual({ purged: 2 });
});

test("one hourly run clears a backlog larger than its batch", async () => {
  const database = await classifiedsDatabase();
  await database.prepare(`WITH RECURSIVE requests(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM requests WHERE i < 2401)
    INSERT INTO classifieds_records (kind, namespace, id, body, version) SELECT 'operation', ?, 'request-' || i, json_object('startedAt', ?), 'v' FROM requests`).bind(whatsappClaimNamespace, now).run();

  expect(await purgeWhatsappClaimRequests(createClassifiedsPersistence({ database }), now + whatsappClaimRetentionMs)).toEqual({ purged: 2401 });
});

/** One signed delivery and the failures it reported. */
async function deliverWhatsapp(env: object, payload: string, secret = "secret") {
  const lines: Array<Record<string, unknown>> = [];
  const spies = (["info", "warn", "error"] as const).map(level => vi.spyOn(console, level).mockImplementation(line => void lines.push(JSON.parse(String(line)))));
  const signature = `sha256=${createHmac("sha256", secret).update(payload).digest("hex")}`;
  const response = await serveWhatsappWebhook(new Request("https://api.test/api/whatsapp/webhook", { method: "POST", body: payload, headers: { "x-hub-signature-256": signature, "x-request-id": "request" } }), env as Env, {
    correlationId: "edge",
    accounts: undefined as unknown as D1Database, recordOfferEvent: undefined, sendMail: async () => {},
    persistence: new Proxy({}, { get: () => {
      throw new RangeError("The delivery reached the records of 5522999999999");
    } }) as ReturnType<typeof createClassifiedsPersistence>,
  });
  for (const spy of spies) spy.mockRestore();
  return { status: response.status, reasons: lines.map(({ event, reason, outcome }) => [event, reason ?? outcome]), log: JSON.stringify(lines) };
}
const whatsappSettings = { WHATSAPP_APP_SECRET: "secret", WHATSAPP_VERIFY_TOKEN: "token", WHATSAPP_PHONE_NUMBER_ID: "1", WHATSAPP_RECEIVER_NUMBER: "552231880088" };
const whatsappFlag = (value: boolean) => ({ FLAGS: { getBooleanDetails: async () => ({ value }) } });
const whatsappPayload = (value: object) => JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value }] }] });
const codeMessage = { type: "text", from: "5522999999999", text: { body: "TM-0000000000000000-00000000" } };

test("the webhook does not exist without its settings and drops deliveries while the release is off", async () => {
  const payload = whatsappPayload({ metadata: { phone_number_id: "1" }, messages: [codeMessage] });

  expect((await deliverWhatsapp({ ...whatsappSettings, WHATSAPP_APP_SECRET: undefined, ...whatsappFlag(true) }, payload)).status).toBe(404);
  const dropped = await deliverWhatsapp({ ...whatsappSettings, ...whatsappFlag(false) }, payload);
  expect(dropped).toMatchObject({ status: 200, reasons: [["business_claim_whatsapp_message", "release_off"]] });
  expect(dropped.log).not.toMatch(/5522999999999|TM-/u);
  const failed = await deliverWhatsapp({ ...whatsappSettings, ...whatsappFlag(true) }, payload);
  expect(failed).toMatchObject({ status: 503, reasons: [["business_claim_whatsapp_delivery", "failed"]] });
  expect(JSON.parse(failed.log)).toEqual([expect.objectContaining({ requestId: "request", correlationId: "edge", causeCode: "range_error" })]);
  expect(failed.log).not.toContain("5522999999999");
});

test.each<[string, string, string[]]>([
  ["another envelope", JSON.stringify({ object: "page", entry: [] }), ["unrecognized_payload"]],
  ["messages without our number's id", whatsappPayload({ messages: [codeMessage] }), ["unrecognized_payload"]],
  ["a text message in another shape", whatsappPayload({ metadata: { phone_number_id: "1" }, messages: [{ type: "text", body: "TM" }] }), ["unrecognized_payload"]],
  ["another receiving number", whatsappPayload({ metadata: { phone_number_id: "2" }, messages: [codeMessage] }), ["other_receiver"]],
  ["an image and a delivery status", whatsappPayload({ metadata: { phone_number_id: "1" }, messages: [{ type: "image" }], statuses: [{}] }), []],
])("a dropped delivery leaves its reason in the log: %s", async (_case, payload, reasons) => {
  const { status, ...logged } = await deliverWhatsapp({ ...whatsappSettings, ...whatsappFlag(true) }, payload);

  expect(status).toBe(200);
  expect(logged.reasons).toEqual(reasons.map(reason => ["business_claim_whatsapp_delivery", reason]));
  expect(logged.log).not.toContain("5522999999999");
});

test("a signature made with another secret is refused and reported", async () => {
  expect(await deliverWhatsapp({ ...whatsappSettings, ...whatsappFlag(true) }, whatsappPayload({}), "another")).toMatchObject({ status: 401, reasons: [["business_claim_whatsapp_delivery", "invalid_signature"]] });
});

const failingFlags: Array<[string, object]> = [
  ["an error code", { FLAGS: { getBooleanDetails: async () => ({ value: false, errorCode: "GENERAL" }) } }],
  ["an exception", { FLAGS: { getBooleanDetails: async () => Promise.reject(new Error("offline")) } }],
];

test.each(failingFlags)("a flag evaluation that fails with %s asks Meta to deliver again", async (_case, flags) => {
  const payload = whatsappPayload({ metadata: { phone_number_id: "1" }, messages: [codeMessage] });

  const failed = await deliverWhatsapp({ ...whatsappSettings, ...flags }, payload);
  expect(failed).toMatchObject({ status: 503, reasons: [["business_claim_whatsapp_delivery", "failed"]] });
  expect(failed.log).toContain("feature_flag_evaluation");
});

test.each(failingFlags)("a flag evaluation that fails with %s fails the open request's read, but not a reviewed request", async (_case, flags) => {
  await save(claimable());
  const claimant = createClassifiedsCapabilities({ persistence: createClassifiedsPersistence({ database: await classifiedsDatabase() }), correlationId: "claim", now: () => now,
    whatsappReceiver: () => releasedWhatsappReceiver({ ...whatsappSettings, ...flags } as unknown as Env), actor: { ...ownerActor, email: "owner@example.test" } });
  const reference = { businessId: "business" };

  await expect(claimant.read("claims.whatsapp", reference)).rejects.toThrow("The feature flag could not be evaluated");
  expect(await claimant.write("claims.submit", { ...reference, responsibleName: "Ana", cnpj: "11.222.333/0001-81", operationId: "submit" })).toMatchObject({ status: "pending" });
});

test("the support inbox reads its own release and stores nothing while it is off or without the sending token", async () => {
  const payload = whatsappPayload({ metadata: { phone_number_id: "1" }, messages: [{ ...codeMessage, id: "wamid.1", timestamp: "1", text: { body: "Bom dia" } }] });
  const env = (flags: object, token?: string) => ({ ...whatsappSettings, ...(token ? { WHATSAPP_ACCESS_TOKEN: token } : {}), ...flags });
  const inboxOnly = (value: boolean) => ({ FLAGS: { getBooleanDetails: async (flagKey: string) => ({ value: value && flagKey === "whatsapp-support-inbox" }) } });

  const claimOff = ["business_claim_whatsapp_message", "release_off"];
  // `deliverWhatsapp` has no accounts database, so a delivery that reached it would fail.
  expect(await deliverWhatsapp(env(inboxOnly(false), "token"), payload)).toMatchObject({ status: 200, reasons: [claimOff] });
  expect(await deliverWhatsapp(env(inboxOnly(true)), payload)).toMatchObject({ status: 200, reasons: [claimOff] });
  const stored = await deliverWhatsapp(env(inboxOnly(true), "token"), payload);
  expect(stored).toMatchObject({ status: 503, reasons: [claimOff, ["business_claim_whatsapp_delivery", "failed"]] });
  expect(stored.log).not.toMatch(/Bom dia|5522999999999/u);
  const malformed = whatsappPayload({ metadata: { phone_number_id: "1" }, statuses: [{ status: "failed" }] });
  expect((await deliverWhatsapp(env(inboxOnly(true), "token"), malformed)).log).toContain("unrecognized_payload");
});

test("a webhook failure is reported once, never as an authentication failure", async () => {
  const lines: string[] = [];
  const spies = (["log", "warn", "error"] as const).map(level => vi.spyOn(console, level).mockImplementation(line => void lines.push(String(line))));
  const payload = whatsappPayload({ metadata: { phone_number_id: "1" }, messages: [codeMessage] });
  const env = { ...whatsappSettings, ...failingFlags[0]![1], AUTHENTICATION_DIAGNOSTICS_ENABLED: "true", BETTER_AUTH_SECRET: "disposable-secret-with-at-least-32-characters", PUBLIC_APP_ORIGIN: "https://tudomacae.test" } as unknown as Env;
  const response = await createApiWorker().fetch(new Request("https://api.test/api/whatsapp/webhook", { method: "POST", body: payload, headers: { "content-type": "application/json", "x-hub-signature-256": `sha256=${createHmac("sha256", "secret").update(payload).digest("hex")}` } }), env);
  for (const spy of spies) spy.mockRestore();

  expect(response.status).toBe(503);
  expect(lines.map(line => (JSON.parse(line) as { event: string }).event)).toEqual(["business_claim_whatsapp_delivery"]);
});

test("a deployment without the settings refuses the webhook before its body is read", () => {
  const request = new Request("https://api.test/api/whatsapp/webhook", { method: "POST", body: "{}" });
  const refused = (env: object) => rejectRequest(request, { PUBLIC_APP_ORIGIN: "https://tudomacae.test", ...env } as unknown as Env, "/api/whatsapp/webhook", false, {})?.status;

  expect([refused({}), refused(whatsappSettings)]).toEqual([404, undefined]);
});
