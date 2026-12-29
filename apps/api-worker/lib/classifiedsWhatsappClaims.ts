import { z } from "zod";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import { createWhatsappBusinessClaims, whatsappClaimReviewReason, type OfferedWhatsappClaim, type WhatsappClaimReviewReason, type WhatsappClaimView } from "@tudomacae/advertiser-identity/businessClaimWhatsapp";
import type { ClassifiedsActor } from "./classifiedsCapabilities";
import { createClassifiedsWhatsappClaimStore } from "./db/classifiedsWhatsappClaims";
import type { OfferEvent } from "./offerEvents";
import { sha256 } from "./sha256";

const reference = z.object({ businessId: z.string().min(1).max(128) });

type WhatsappClaims = Parameters<typeof createWhatsappBusinessClaims>[0];
export type WhatsappClaimant = { email: string; internal: boolean };

/** One composition for the claimant's requests and for the messages that confirm them. */
export function composeWhatsappClaims(dependencies: {
  persistence: ClassifiedsPersistence; now(): number; newId(): string;
  /** The account behind a request; `null` once it is disabled, deleted or without a confirmed e-mail. */
  claimant(uid: string): Promise<WhatsappClaimant | null>;
  record?: ((event: OfferEvent) => void) | undefined;
  notify?: WhatsappClaims["notify"];
}) {
  const internal = new Map<string, boolean>();
  return createWhatsappBusinessClaims({
    store: createClassifiedsWhatsappClaimStore(dependencies),
    now: dependencies.now, newId: dependencies.newId,
    digest: sha256,
    async account(uid) {
      const account = await dependencies.claimant(uid);
      internal.set(uid, account?.internal === true);
      return account;
    },
    observe(event) {
      const common = { actorId: event.claimantId, identityId: event.businessId, identityType: "business" as const, ...(internal.get(event.claimantId) ? { internalActor: true } : {}) };
      if (event.name === "started") dependencies.record?.({ ...common, name: "business_claim_whatsapp_started" });
      else if (event.name === "suspended") dependencies.record?.({ ...common, name: "business_claim_whatsapp_suspended", reason: event.reason });
      else dependencies.record?.({ ...common, name: "business_claimed", method: "whatsapp" });
    },
    ...(dependencies.notify ? { notify: dependencies.notify } : {}),
  });
}

/** The claimant's side. `null` means the path is not offered: its release is off or no receiving number is configured. */
export function createClassifiedsWhatsappClaims(dependencies: {
  persistence: ClassifiedsPersistence; now(): number; newId(): string;
  recordOfferEvent: (event: OfferEvent) => void;
  receiver: (() => Promise<string | undefined>) | undefined;
}) {
  const claims = composeWhatsappClaims({ ...dependencies, record: dependencies.recordOfferEvent, claimant: async () => null });
  const actorOf = (actor: ClassifiedsActor) => ({
    id: actor.uid, admin: actor.admin, ...(actor.email ? { email: actor.email } : {}), ...(actor.emailVerified !== undefined ? { emailVerified: actor.emailVerified } : {}),
  });
  async function offered(answer: () => Promise<WhatsappClaimView>): Promise<OfferedWhatsappClaim> {
    const receiver = await dependencies.receiver?.();
    return receiver ? { ...await answer(), receiver } : null;
  }
  return {
    isOffered: async () => Boolean(await dependencies.receiver?.()),
    read: (input: unknown, actor: ClassifiedsActor) => offered(() => claims.readOwn({ ...reference.parse(input), actor: actorOf(actor) })),
    start: (input: unknown, actor: ClassifiedsActor) => offered(() => claims.start({ ...reference.extend({ operationId: z.string().optional() }).parse(input), actor: actorOf(actor) })),
    /** Why this account asks for a review although the path was offered; `undefined` when it was not, as in a contest. It only measures, so a failure never stops the request. */
    async reviewReason(input: unknown, actor: ClassifiedsActor) {
      const view = await offered(() => claims.readOwn({ ...reference.parse(input), actor: actorOf(actor) })).catch(() => null);
      return view?.claimable ? whatsappClaimReviewReason(view) : undefined;
    },
    reviewRequested({ businessId, claimantId, reason }: { businessId: string; claimantId: string; reason: WhatsappClaimReviewReason }) {
      dependencies.recordOfferEvent({ name: "business_claim_review_requested", actorId: claimantId, identityId: businessId, identityType: "business", reason });
    },
  };
}
