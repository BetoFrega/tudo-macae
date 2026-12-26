import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import type { MailDelivery } from "./afterResponse";
import type { BusinessClaimMail } from "./businessClaimMail";
import { createBusinessClaimNotifier } from "./businessClaimNotifier";
import { businessClaimWhatsappFlag } from "./businessClaimRelease";
import { composeWhatsappClaims } from "./classifiedsWhatsappClaims";
import { readIdentityAccount } from "./db/identityAccounts";
import { classifiedsFailureCause } from "../diagnostics";
import { eventOrigin } from "./eventOrigin";
import { flagReleasedOrFailed } from "./flagRelease";
import { sameSecret } from "./humanChallenge";
import type { OfferEvent } from "./offerEvents";
import { receiveInboxDelivery, type SupportInboxDependencies } from "./supportInbox";

export const whatsappWebhookPath = "/api/whatsapp/webhook";
/** Meta sends payloads of up to 3 MB. */
export const whatsappWebhookBodyLimit = 3 * 1024 * 1024;

/** Worker secrets; a deployment without them has no receiver, so the webhook answers 404 and the path is not offered. */
type WhatsappEnv = Env & { WHATSAPP_APP_SECRET?: string; WHATSAPP_VERIFY_TOKEN?: string };

/** Our number that receives the messages, only when every setting that proves a message's origin is present. */
export function whatsappReceiver(env: WhatsappEnv) {
  const { WHATSAPP_APP_SECRET: appSecret, WHATSAPP_VERIFY_TOKEN: verifyToken, WHATSAPP_PHONE_NUMBER_ID: phoneNumberId, WHATSAPP_RECEIVER_NUMBER: number } = env;
  return appSecret && verifyToken && phoneNumberId && number ? { appSecret, verifyToken, phoneNumberId, number } : undefined;
}

/** The number the claim page shows; the configuration is checked first, so an unconfigured deployment reads no flag. A failed evaluation throws: `undefined` ends the wait of an open page. */
export async function releasedWhatsappReceiver(env: Env) {
  const number = whatsappReceiver(env)?.number;
  return number && await flagReleasedOrFailed(env.FLAGS, businessClaimWhatsappFlag) ? number : undefined;
}

type Receiver = NonNullable<ReturnType<typeof whatsappReceiver>>;

/** Meta signs the exact bytes it sends with the app secret. */
async function signedByMeta(request: Request, body: ArrayBuffer, secret: string) {
  const signature = /^sha256=([0-9a-f]{64})$/u.exec(request.headers.get("x-hub-signature-256") ?? "")?.[1];
  if (!signature) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  return crypto.subtle.verify("HMAC", key, Uint8Array.from(signature.match(/../gu)!, byte => Number.parseInt(byte, 16)), body);
}

const envelope = z.object({
  object: z.literal("whatsapp_business_account"),
  entry: z.array(z.object({ changes: z.array(z.object({ field: z.string(), value: z.unknown() })) })),
});
const messagesValue = z.object({ metadata: z.object({ phone_number_id: z.string() }), messages: z.array(z.unknown()).default([]) });
/** Meta omits `from` when it only knows the sender's WhatsApp id. */
const textMessage = z.object({ type: z.literal("text"), from: z.string().optional().catch(undefined), text: z.object({ body: z.string() }) });
const otherMessage = z.object({ type: z.string().refine(type => type !== "text") });

type DroppedReason = "unrecognized_payload" | "other_receiver";
type Received = { text: string; sender: string | undefined };

/** A text message, the reason it was dropped, or nothing for the types people also send, such as images. */
function receivedMessage(message: unknown): Received | DroppedReason | undefined {
  const { data } = textMessage.safeParse(message);
  if (data) return { text: data.text.body, sender: data.from };
  return otherMessage.safeParse(message).success ? undefined : "unrecognized_payload";
}

/** What Meta reports outside `messages` never confirms a request, so it is ignored. */
function receivedChange(change: { field: string; value: unknown }, phoneNumberId: string) {
  if (change.field !== "messages") return [];
  const { data } = messagesValue.safeParse(change.value);
  if (!data) return ["unrecognized_payload" as const];
  return data.metadata.phone_number_id === phoneNumberId ? data.messages.map(receivedMessage) : ["other_receiver" as const];
}

/** Text messages sent to our number, and why anything that could have been one was dropped. */
function receivedMessages(payload: unknown, phoneNumberId: string) {
  const { data } = envelope.safeParse(payload);
  const received = data ? data.entry.flatMap(entry => entry.changes).flatMap(change => receivedChange(change, phoneNumberId)) : ["unrecognized_payload" as const];
  return {
    messages: received.filter(item => typeof item === "object"),
    dropped: new Set(received.filter(item => typeof item === "string")),
  };
}

/** Meta checks the address once, when it is registered. */
async function handshake(request: Request, receiver: Receiver) {
  const query = new URL(request.url).searchParams;
  const challenge = query.get("hub.challenge") ?? "";
  const admitted = query.get("hub.mode") === "subscribe" && await sameSecret(query.get("hub.verify_token") ?? "", receiver.verifyToken);
  return admitted && /^\w{1,256}$/u.test(challenge)
    ? new Response(challenge, { headers: { "content-type": "text/plain" } })
    : new Response(null, { status: 403 });
}

type WebhookDependencies = {
  correlationId: string;
  accounts: D1Database; persistence: ClassifiedsPersistence | undefined;
  recordOfferEvent: ((event: OfferEvent) => void) | undefined;
  sendMail: (mail: BusinessClaimMail, delivery?: MailDelivery) => Promise<void>;
} & Pick<SupportInboxDependencies, "waitUntil" | "whatsappRequest">;

/** The ids the response also carries, so a delivery is found by either one. */
const originOf = (request: Request, env: Env, correlationId: string) => ({ ...eventOrigin(env), requestId: request.headers.get("x-request-id"), correlationId });
type Origin = ReturnType<typeof originOf>;

/** A delivery that confirmed nothing because of its signature, its shape or a failure of ours. It never carries content or phones. */
function reportDelivery(origin: Origin, reason: DroppedReason | "invalid_signature" | "failed", causeCode?: string) {
  const entry = { event: "business_claim_whatsapp_delivery", ...origin, outcome: "failed", reason, ...(causeCode ? { causeCode } : {}) };
  if (reason === "failed") console.error(JSON.stringify({ severity: "ERROR", ...entry }));
  else console.warn(JSON.stringify({ severity: "WARNING", ...entry }));
}

/** Applies each message to the request its code names; only the outcome is logged. */
async function applyMessages(messages: ReturnType<typeof receivedMessages>["messages"], env: Env, origin: Origin, { accounts, persistence, recordOfferEvent, sendMail }: WebhookDependencies) {
  // With the release off a delivery is acknowledged and dropped, so turning it on later replays nothing. A failed evaluation is ours: Meta must deliver again.
  if (!messages.length) return;
  if (!await flagReleasedOrFailed(env.FLAGS, businessClaimWhatsappFlag)) {
    console.info(JSON.stringify({ event: "business_claim_whatsapp_message", ...origin, outcome: "release_off" }));
    return;
  }
  if (!persistence) throw new Error("Classifieds persistence is not configured");
  const claims = composeWhatsappClaims({
    persistence, now: Date.now, newId: randomUUID, record: recordOfferEvent, claimant: uid => readClaimant(accounts, uid),
    notify: createBusinessClaimNotifier({ persistence, actorEmail: undefined, now: Date.now, sendMail, publicOrigin: env.PUBLIC_APP_ORIGIN, administratorEmails: undefined,
      warn: (event, details) => console.warn(JSON.stringify({ severity: "WARNING", event, ...origin, outcome: "failed", ...details })) }),
  });
  for (const message of messages) {
    const outcome = await claims.receive(message);
    if (outcome !== "ignored") console.info(JSON.stringify({ event: "business_claim_whatsapp_message", ...origin, outcome }));
  }
}

async function readClaimant(accounts: D1Database, uid: string) {
  const account = await readIdentityAccount(accounts, uid);
  if (!account || account.disabled || !account.emailVerified) return null;
  return { email: account.email, internal: account.claims.admin === true || account.claims.editor === true };
}

async function receiveDelivery(request: Request, env: WhatsappEnv, receiver: Receiver, origin: Origin, dependencies: WebhookDependencies) {
  const body = await request.arrayBuffer();
  if (!await signedByMeta(request, body, receiver.appSecret)) {
    reportDelivery(origin, "invalid_signature");
    return 401;
  }
  const payload: unknown = JSON.parse(new TextDecoder().decode(body));
  const { messages, dropped } = receivedMessages(payload, receiver.phoneNumberId);
  // Meta does not repeat an acknowledged delivery, so a wrong setting or a new format shows only here.
  for (const reason of dropped) reportDelivery(origin, reason);
  await applyMessages(messages, env, origin, dependencies);
  // Each path has its own release, and both accept the same delivery twice, so a failure here may repeat the whole of it.
  await receiveInboxDelivery(payload, env, { ...dependencies, correlationId: origin.requestId });
  return 200;
}

/**
 * Receives what people send to our WhatsApp number. A message carrying a request's code goes only to its claim, which keeps
 * neither text nor sender; the support inbox stores the others. Nothing of either is logged. A failure answers 503, and Meta delivers again.
 */
export async function serveWhatsappWebhook(request: Request, env: WhatsappEnv, dependencies: WebhookDependencies) {
  const receiver = whatsappReceiver(env);
  if (!receiver) return new Response(null, { status: 404 });
  if (request.method === "GET") return handshake(request, receiver);
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "GET, POST" } });
  const origin = originOf(request, env, dependencies.correlationId);
  try {
    return new Response(null, { status: await receiveDelivery(request, env, receiver, origin, dependencies) });
  }
  catch (error) {
    reportDelivery(origin, "failed", classifiedsFailureCause(error));
    return new Response(null, { status: 503 });
  }
}
