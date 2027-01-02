import type { AdvertiserIdentityType } from "@tudomacae/advertiser-identity/model";
import { isSyntheticJourneyEmail } from "./humanChallenge";
import type { WhatsappClaimReviewReason, WhatsappClaimSuspension } from "@tudomacae/advertiser-identity/businessClaimWhatsapp";

/**
 * New Classifieds supply and the claims that lead to it, recorded after each write commits; `actorId` is the account `uid` that acted.
 * `internalActor` marks an admin, editor or production-journey account: the events carry no person profile, so
 * PostHog's internal-user filter can only exclude them through this event property.
 */
export type OfferEvent = { actorId: string; identityType?: AdvertiserIdentityType; internalActor?: boolean } & (
  | { name: "ad_published"; adId: string; categoryId: string; subcategoryId: string }
  | { name: "advertiser_identity_created"; identityId: string }
  | { name: "business_claimed"; identityId: string; method: "review" | "whatsapp" }
  | { name: "business_claim_whatsapp_started"; identityId: string }
  /** A conflict stopped the automatic transfer. */
  | { name: "business_claim_whatsapp_suspended"; identityId: string; reason: WhatsappClaimSuspension }
  /** A person who could have used the WhatsApp path sent a request for review instead. */
  | { name: "business_claim_review_requested"; identityId: string; reason: WhatsappClaimReviewReason }
  | { name: "business_referral_attributed"; identityId: string; referrerId: string }
  | { name: "business_offer_notice_sent"; businessId: string; adId: string; recipients: number }
  | { name: "offers_consent_changed"; granted: boolean; source: "signup" | "preferences" | "email-link" }
);

const captureUrl = "https://eu.i.posthog.com/i/v0/e/";

function eventProperties(event: OfferEvent) {
  const common = { ...(event.identityType ? { identity_type: event.identityType } : {}), ...(event.internalActor ? { internal_actor: true } : {}) };
  if (event.name === "ad_published") return { ad_id: event.adId, category_id: event.categoryId, subcategory_id: event.subcategoryId, ...common };
  if (event.name === "business_offer_notice_sent") return { business_id: event.businessId, ad_id: event.adId, recipients: event.recipients, ...common };
  if (event.name === "offers_consent_changed") return { granted: event.granted, source: event.source, ...common };
  return {
    identity_id: event.identityId, ...("referrerId" in event ? { referrer_id: event.referrerId } : {}),
    ...("method" in event ? { claim_method: event.method } : {}), ...("reason" in event ? { reason: event.reason } : {}), ...common,
  };
}

/**
 * Sends each event to PostHog without holding the response: delivery runs in
 * `waitUntil`, and a refused or failed delivery becomes a structured log line,
 * never an error of the domain operation that already committed.
 * Without a project token (local runs, qualification) nothing is sent.
 */
export function createOfferEvents(dependencies: {
  projectToken: string | undefined;
  environment: string | undefined;
  release: string | undefined;
  fetch: typeof fetch;
  waitUntil(promise: Promise<unknown>): void;
  log(line: string): void;
  now(): number;
}) {
  // workerd's `fetch` throws `Illegal invocation` when called as a method of `dependencies`.
  const { projectToken, fetch: send } = dependencies;
  const reportFailure = (event: OfferEvent, status?: number) => dependencies.log(JSON.stringify({
    severity: "WARNING", event: "offer_event_delivery_failed", service: "api-worker",
    environment: dependencies.environment ?? "unknown", release: dependencies.release ?? "unknown",
    outcome: "failed", offerEvent: event.name, ...(status ? { status } : {}),
  }));
  return (event: OfferEvent) => {
    if (!projectToken?.startsWith("phc_")) return;
    const delivery = send(captureUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        api_key: projectToken,
        event: event.name,
        distinct_id: event.actorId,
        timestamp: new Date(dependencies.now()).toISOString(),
        properties: {
          ...eventProperties(event),
          environment: dependencies.environment,
          // Weekly supply counts need no person profile; anonymous events cost about a quarter of identified ones.
          $process_person_profile: false,
        },
      }),
      signal: AbortSignal.timeout(5000),
    }).then((response) => {
      if (!response.ok) reportFailure(event, response.status);
    }, () => reportFailure(event));
    dependencies.waitUntil(delivery);
  };
}

/** Marks the events of internal accounts (admin, editor, production journey), which PostHog's internal-user filter excludes. */
export function actorOfferEvents(actor: { admin: boolean; editor: boolean; email?: string } | undefined, record: ((event: OfferEvent) => void) | undefined) {
  const internal = actor?.admin === true || actor?.editor === true || isSyntheticJourneyEmail(actor?.email) ? { internalActor: true } : {};
  return (event: OfferEvent) => record?.({ ...event, ...internal });
}
