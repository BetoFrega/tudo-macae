import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import type { MailDelivery } from "./afterResponse";
import type { BusinessClaimMail } from "./businessClaimMail";
import { createBusinessClaimNotifier } from "./businessClaimNotifier";
import { businessClaimWhatsappFlag } from "./businessClaimRelease";
import { composeWhatsappClaims } from "./classifiedsWhatsappClaims";
import { readIdentityAccount } from "./db/identityAccounts";
import { flagReleased, flagReleasedOrClosed } from "./flagRelease";
import { sameSecret } from "./humanChallenge";
import type { OfferEvent } from "./offerEvents";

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

/** The number the claim page shows; the configuration is checked first, so an unconfigured deployment reads no flag. */
export async function releasedWhatsappReceiver(env: Env) {
  const number = whatsappReceiver(env)?.number;
  return number && await flagReleased(env.FLAGS, businessClaimWhatsappFlag) ? number : undefined;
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

/** Text messages sent to our number; everything else Meta reports, including messages to its other numbers, is dropped. */
function receivedMessages(payload: unknown, phoneNumberId: string) {
  const changes = envelope.safeParse(payload).data?.entry.flatMap(entry => entry.changes) ?? [];
  return changes.flatMap((change) => {
    const value = change.field === "messages" ? messagesValue.safeParse(change.value).data : undefined;
    if (value?.metadata.phone_number_id !== phoneNumberId) return [];
    return value.messages.flatMap((message) => {
      const { data } = textMessage.safeParse(message);
      return data ? [{ text: data.text.body, sender: data.from }] : [];
    });
  });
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
  accounts: D1Database; persistence: ClassifiedsPersistence | undefined;
  recordOfferEvent: ((event: OfferEvent) => void) | undefined;
  sendMail: (mail: BusinessClaimMail, delivery?: MailDelivery) => Promise<void>;
};

/** Applies each message to the request its code names; only the outcome is logged. */
async function applyMessages(messages: ReturnType<typeof receivedMessages>, env: Env, correlationId: string | null, { accounts, persistence, recordOfferEvent, sendMail }: WebhookDependencies & { persistence: ClassifiedsPersistence }) {
  const context = { service: "api-worker", environment: env.WORKERS_ENVIRONMENT ?? "unknown", release: env.CF_VERSION_METADATA?.id ?? "unknown", correlationId };
  const claims = composeWhatsappClaims({
    persistence, now: Date.now, newId: randomUUID, record: recordOfferEvent, claimant: uid => readClaimant(accounts, uid),
    notify: createBusinessClaimNotifier({ persistence, actorEmail: undefined, now: Date.now, sendMail, publicOrigin: env.PUBLIC_APP_ORIGIN, administratorEmails: undefined,
      warn: (event, details) => console.warn(JSON.stringify({ severity: "WARNING", event, ...context, outcome: "failed", ...details })) }),
  });
  for (const message of messages) {
    const outcome = await claims.receive(message);
    if (outcome !== "ignored") console.info(JSON.stringify({ event: "business_claim_whatsapp_message", ...context, outcome }));
  }
}

async function readClaimant(accounts: D1Database, uid: string) {
  const account = await readIdentityAccount(accounts, uid);
  if (!account || account.disabled || !account.emailVerified) return null;
  return { email: account.email, internal: account.claims.admin === true || account.claims.editor === true };
}

async function receiveDelivery(request: Request, env: WhatsappEnv, receiver: Receiver, dependencies: WebhookDependencies) {
  const body = await request.arrayBuffer();
  if (!await signedByMeta(request, body, receiver.appSecret)) return 401;
  const messages = receivedMessages(JSON.parse(new TextDecoder().decode(body)), receiver.phoneNumberId);
  const correlationId = request.headers.get("x-request-id");
  // With the release off a delivery is acknowledged and dropped, so turning it on later replays nothing.
  if (!messages.length || !await flagReleasedOrClosed(env, businessClaimWhatsappFlag, correlationId)) return 200;
  const { persistence } = dependencies;
  if (!persistence) return 503;
  await applyMessages(messages, env, correlationId, { ...dependencies, persistence });
  return 200;
}

/**
 * Receives what people send to our WhatsApp number. Only a message carrying a request's code has any effect; the text and
 * the sender of every message are neither stored nor logged. A thrown failure answers 503, and Meta delivers again.
 */
export async function serveWhatsappWebhook(request: Request, env: WhatsappEnv, dependencies: WebhookDependencies) {
  const receiver = whatsappReceiver(env);
  if (!receiver) return new Response(null, { status: 404 });
  if (request.method === "GET") return handshake(request, receiver);
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "GET, POST" } });
  return new Response(null, { status: await receiveDelivery(request, env, receiver, dependencies) });
}
