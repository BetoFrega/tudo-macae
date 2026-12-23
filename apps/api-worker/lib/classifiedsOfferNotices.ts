import { randomUUID } from "node:crypto";
import { z } from "zod";
import { AdvertiserProfileAccessError } from "@tudomacae/advertiser-identity/advertiserProfiles";
import { createBusinessOfferNotices } from "@tudomacae/advertiser-identity/businessOfferNotice";
import type { BusinessReferralProgress } from "@tudomacae/advertiser-identity/businessReferral";
import { createOffersConsent } from "@tudomacae/advertiser-identity/offersConsent";
import type { AdvertiserProfileData } from "@tudomacae/advertiser-identity/model";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import type { BusinessClaimMail } from "./businessClaimMail";
import { offerNoticeMail } from "./businessOfferNoticeMail";
import type { ClassifiedsActor } from "./classifiedsCapabilities";
import { createClassifiedsOfferNoticeStore, type ContactableAccounts } from "./db/classifiedsOfferNotices";
import { createClassifiedsOffersConsentStore } from "./db/classifiedsOffersConsents";
import type { OfferEvent } from "./offerEvents";

const adInput = z.strictObject({ adId: z.string().min(1).max(128) });
const sendInput = adInput.extend({ idempotencyKey: z.uuid() });
const consentInput = z.strictObject({ granted: z.boolean(), source: z.enum(["signup", "preferences"]) });
const tokenInput = z.strictObject({ token: z.string().min(1).max(100) });

/** Every operation but `offersConsent.revoke` acts on the signed-in account and opens only with the `business-points-store` flag. */
export function createClassifiedsOfferNotices(dependencies: {
  persistence: ClassifiedsPersistence; database?: D1Database; now(): number;
  progress: { assess(businesses: AdvertiserProfileData[]): Promise<BusinessReferralProgress[]> };
  /** Only an explicit `true` opens the store; off, absent or failing, it answers as if it did not exist. */
  pointsStoreReleased?: (() => Promise<boolean>) | undefined;
  contactableAccounts?: ContactableAccounts | undefined; sendMail?: ((mail: BusinessClaimMail) => Promise<void>) | undefined; publicOrigin?: string | undefined;
  recordOfferEvent(event: OfferEvent): void;
  environment?: string | undefined; release?: string | undefined; correlationId: string;
}) {
  function database() {
    if (!dependencies.database) throw new Error("The points store needs the Classifieds database.");
    return dependencies.database;
  }
  const consent = () => createOffersConsent({ store: createClassifiedsOffersConsentStore(database()), now: dependencies.now, newToken: randomUUID });
  /** The signed-in account, once the release is open; a visitor is refused before the flag is read. */
  async function opened(actor: () => ClassifiedsActor) {
    const value = actor();
    if (await dependencies.pointsStoreReleased?.().catch(() => false) !== true) throw new AdvertiserProfileAccessError("not-found");
    return value;
  }
  /** The token from the notice e-mail is the recipient's only credential; it can do nothing but revoke, and works with the flag off. */
  async function revoke(input: unknown) {
    const result = await consent().revoke(tokenInput.parse(input));
    if (result.revoked) dependencies.recordOfferEvent({ name: "offers_consent_changed", actorId: result.userId, granted: false, source: "email-link" });
    return { revoked: result.revoked };
  }
  function notices() {
    const { contactableAccounts: accounts, sendMail, publicOrigin } = dependencies;
    if (!accounts || !sendMail || !publicOrigin) throw new Error("The new-ad notice needs the account database and the mail binding.");
    return createBusinessOfferNotices({
      store: createClassifiedsOfferNoticeStore({ persistence: dependencies.persistence, database: database(), accounts }),
      progress: dependencies.progress, now: dependencies.now,
      deliver: message => sendMail(offerNoticeMail(message, publicOrigin)),
    });
  }
  const report = (fields: Record<string, unknown>, log = console.info) => log(JSON.stringify({
    event: "business_offer_notice", service: "api-worker", environment: dependencies.environment ?? "unknown",
    release: dependencies.release ?? "unknown", correlationId: dependencies.correlationId, ...fields,
  }));

  async function send(input: unknown, actor: ClassifiedsActor) {
    const { adId, idempotencyKey } = sendInput.parse(input);
    const result = await notices().send({ adId, idempotencyKey, ownerId: actor.uid });
    if (result.outcome === "sent" && !result.replayed) {
      const failed = result.failed ?? 0;
      const counts = { businessId: result.businessId, candidates: result.recipients + failed, accepted: result.recipients, failed };
      if (failed > 0) report({ severity: "WARNING", outcome: "partially_sent", ...counts }, console.warn);
      else report({ outcome: "sent", ...counts });
      dependencies.recordOfferEvent({ name: "business_offer_notice_sent", actorId: actor.uid, businessId: result.businessId, adId, recipients: result.recipients });
    }
    else if (result.outcome === "refused") report({ outcome: "refused", reason: result.quote.refusal });
    else if (result.outcome === "pending") report({ outcome: "pending" });
    // No message was accepted, or the request that delivered stopped before finishing; the spend was returned, so the owner can try again.
    else if (result.outcome === "undelivered") {
      report({ severity: "ERROR", outcome: "failed", ...(result.failed === undefined ? { reason: "unfinished" } : { candidates: result.failed, accepted: 0, failed: result.failed }) }, console.error);
    }
    return result;
  }

  return {
    async read(operation: string, input: unknown, actor: () => ClassifiedsActor) {
      if (operation === "offerNotices.quote") return notices().quote({ ...adInput.parse(input), ownerId: (await opened(actor)).uid });
      if (operation === "offersConsent.mine") return consent().read({ userId: (await opened(actor)).uid });
    },
    async write(operation: string, input: unknown, actor: () => ClassifiedsActor) {
      if (operation === "offersConsent.revoke") return revoke(input);
      if (operation === "offerNotices.send") return send(input, await opened(actor));
      if (operation === "offersConsent.change") {
        const { uid } = await opened(actor);
        const value = consentInput.parse(input);
        const result = await consent().change({ ...value, userId: uid });
        dependencies.recordOfferEvent({ name: "offers_consent_changed", actorId: uid, granted: value.granted, source: value.source });
        return result;
      }
    },
  };
}
