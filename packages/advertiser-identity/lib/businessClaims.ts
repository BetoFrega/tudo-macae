import { z } from "zod";
import {
  businessClaimPhotoKey, businessClaimPhotosSchema, businessClaimVerifications, normalizeCnpj, photosOf, storeBusinessClaimPhotos,
  type BusinessClaimEvidence, type BusinessClaimPhotoStore, type BusinessClaimPhotoType,
} from "./businessClaimEvidence";
import { BusinessClaimError, fieldMessages, type BusinessClaimField, type BusinessClaimFieldErrors } from "./businessClaimErrors";
import {
  admitClaim, contestOf, decideClaim, isReviewable, latestOf, owningClaim,
  type BusinessClaim, type BusinessClaimChange, type BusinessClaimContest, type BusinessClaimLedger, type BusinessClaimNotice, type ClaimedBusiness, type ReviewableClaim,
} from "./businessClaimLedger";

export interface PendingBusinessClaims {
  businessId: string;
  title: string;
  revision: number;
  claims: ReviewableClaim[];
  /** The phones the page publishes now, for the confirmation call. Empty in a contest: the owner may have changed them. */
  phones: string[];
  /** Present when the pending claims contest the current owner; approving one then needs a call to `publishedPhones`. */
  contest?: BusinessClaimContest;
}

export interface BusinessClaimStore {
  read(businessId: string): Promise<{ ledger: BusinessClaimLedger; business: ClaimedBusiness | null }>;
  /** Applies `change` atomically with the Business it reads; a thrown error commits nothing. */
  transact(businessId: string, change: (ledger: BusinessClaimLedger, business: ClaimedBusiness | null) => BusinessClaimChange): Promise<BusinessClaimLedger>;
  /** Every ledger with at least one pending claim, oldest first. */
  listPending(): Promise<Array<{ businessId: string; ledger: BusinessClaimLedger; business: ClaimedBusiness | null }>>;
}

export interface BusinessClaimActor {
  id: string;
  admin: boolean;
  /** Read from the account by the server, never from the request. */
  email?: string;
  emailVerified?: boolean;
}

const identifier = z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/u);

const cnpjSchema = z.string().max(32).transform((value, context) => {
  const cnpj = normalizeCnpj(value);
  if (!cnpj) context.addIssue({ code: "custom", message: fieldMessages.cnpj });
  return cnpj ?? "";
});
const submissionBase = z.object({
  responsibleName: z.string().trim().min(1).max(120),
  note: z.string().trim().max(500).optional().transform(value => value || undefined),
});
const cnpjSubmission = submissionBase.extend({ cnpj: cnpjSchema });
const photoSubmission = submissionBase.extend({ photos: businessClaimPhotosSchema(fieldMessages.photos) });

const decision = z.discriminatedUnion("outcome", [
  z.object({ outcome: z.literal("approved"), verification: z.enum(businessClaimVerifications) }),
  z.object({ outcome: z.literal("rejected"), reason: z.string().trim().min(1).max(300) }),
]);

function fieldErrors(error: z.ZodError, fallback: BusinessClaimField): BusinessClaimFieldErrors {
  const fields: BusinessClaimFieldErrors = {};
  for (const issue of error.issues) {
    const name = issue.path[0];
    const field = typeof name === "string" && name in fieldMessages ? name as BusinessClaimField : fallback;
    fields[field] = fieldMessages[field];
  }
  return fields;
}

type ParsedSubmission = z.output<typeof submissionBase> & ({ cnpj: string; photos?: never } | { photos: Array<{ bytes: Uint8Array; mimeType: BusinessClaimPhotoType }>; cnpj?: never });

/** A claim carries either a CNPJ or photos, never both; without photos it is a CNPJ claim. */
function parseSubmission(input: { responsibleName: unknown; cnpj?: unknown; photos?: unknown; note?: unknown }): ParsedSubmission {
  if (input.photos !== undefined && input.cnpj !== undefined) throw new BusinessClaimError("validation");
  const result = input.photos === undefined ? cnpjSubmission.safeParse({ ...input, cnpj: input.cnpj ?? "" }) : photoSubmission.safeParse(input);
  if (!result.success) throw new BusinessClaimError("validation", fieldErrors(result.error, input.photos === undefined ? "cnpj" : "photos"));
  return result.data;
}

function parseDecision(input: { outcome?: unknown; verification?: unknown; reason?: unknown }) {
  const result = decision.safeParse(input);
  if (!result.success) throw new BusinessClaimError("validation", fieldErrors(result.error, input.outcome === "rejected" ? "reason" : "verification"));
  return result.data;
}

export function assertIdentifiers(...values: unknown[]) {
  if (values.some(value => !identifier.safeParse(value).success)) throw new BusinessClaimError("validation");
}

/** What the claimant may see of their own request: never another claimant's data. */
export interface OwnBusinessClaim {
  status: BusinessClaim["status"];
  submittedAt: number;
  /** The submission that opened the request, repeated or not: another one that met it under review reads a different id. */
  operationId?: string;
  reason?: string;
}

function ownView(claim: BusinessClaim | undefined): OwnBusinessClaim | null {
  if (!claim) return null;
  return {
    status: claim.status, submittedAt: claim.submittedAt,
    ...(claim.operationId ? { operationId: claim.operationId } : {}),
    ...(claim.status === "rejected" && claim.review?.reason ? { reason: claim.review.reason } : {}),
  };
}

/** Only an explicit `true` opens a release; an absent or failing decision keeps it closed. */
async function released(decision: (() => Promise<boolean>) | undefined) {
  return await decision?.().catch(() => false) === true;
}

export function createBusinessClaims(dependencies: {
  store: BusinessClaimStore;
  /** Absent, claims with photos are refused as unavailable; CNPJ claims keep working. */
  photos?: BusinessClaimPhotoStore;
  /** The release of contests; only an explicit `true` accepts a claim against a Business a claim already transferred. */
  contestsReleased?: () => Promise<boolean>;
  now: () => number;
  newId: () => string;
  /** Called after a new claim for a claimable Business commits; contests and repeated submissions do not call it. */
  opened?: (event: { businessId: string; claimantId: string }) => void;
  /** Called after an approval commits, with the account that now owns the Business. */
  claimed?: (event: { businessId: string; ownerId: string }) => void;
  /** Delivery failures must not undo the committed review; the caller reports them. */
  notify?: (notices: BusinessClaimNotice[]) => Promise<void>;
}) {
  async function notifyAll(notices: BusinessClaimNotice[]) {
    if (notices.length > 0) await dependencies.notify?.(notices);
  }
  function reportOpened(notices: BusinessClaimNotice[], event: { businessId: string; claimantId: string }) {
    if (notices.some(notice => notice.outcome === "claim_opened")) dependencies.opened?.(event);
  }
  return {
    async readOwn(input: { businessId: string; actor: BusinessClaimActor }) {
      assertIdentifiers(input.businessId, input.actor.id);
      const { ledger, business } = await dependencies.store.read(input.businessId);
      const owning = owningClaim(ledger, business);
      return {
        claimable: business?.claimable === true,
        contestable: Boolean(owning) && business?.ownerId !== input.actor.id,
        owner: business?.ownerId === input.actor.id,
        claim: ownView(latestOf(ledger, input.actor.id)),
      };
    },
    /** Public: whether the page may offer a contest. It reveals only that a claim transferred the Business. */
    async readContestable(input: { businessId: string }) {
      assertIdentifiers(input.businessId);
      const { ledger, business } = await dependencies.store.read(input.businessId);
      return { contestable: Boolean(owningClaim(ledger, business)) };
    },
    async submit(input: { businessId: string; operationId: string; actor: BusinessClaimActor; responsibleName: unknown; cnpj?: unknown; photos?: unknown; note?: unknown }) {
      assertIdentifiers(input.businessId, input.operationId, input.actor.id);
      const value = parseSubmission(input);
      if (input.actor.emailVerified !== true || !input.actor.email) throw new BusinessClaimError("unverified_email");
      const claimantEmail = input.actor.email;
      const claimId = dependencies.newId();
      let evidence: BusinessClaimEvidence = { kind: "cnpj", cnpj: value.cnpj ?? "" };
      let stored: string[] = [];
      if (value.photos) {
        // A claimant already under review keeps that request, so their new photos are never stored.
        const current = latestOf((await dependencies.store.read(input.businessId)).ledger, input.actor.id);
        if (current?.status === "pending") return ownView(current)!;
        if (!dependencies.photos) throw new BusinessClaimError("unavailable");
        ({ evidence, keys: stored } = await storeBusinessClaimPhotos(dependencies.photos, input.businessId, claimId, value.photos, dependencies.newId));
      }
      let created = false;
      let notices: BusinessClaimNotice[] = [];
      const contestsOpen = await released(dependencies.contestsReleased);
      const claim: BusinessClaim = {
        id: claimId, claimantId: input.actor.id, operationId: input.operationId, claimantEmail, status: "pending",
        responsibleName: value.responsibleName, evidence,
        ...(value.note ? { note: value.note } : {}), submittedAt: dependencies.now(),
      };
      try {
        const ledger = await dependencies.store.transact(input.businessId, (ledger, business) => {
          const admitted = admitClaim(ledger, business, { businessId: input.businessId, claim, contestsOpen });
          ({ created, notices } = admitted);
          return admitted.change;
        });
        reportOpened(notices, { businessId: input.businessId, claimantId: input.actor.id });
        await notifyAll(notices);
        return ownView(latestOf(ledger, input.actor.id))!;
      }
      finally {
        // Photos no committed claim references are removed now; the bucket's expiry rule catches a failed removal.
        if (!created) await Promise.allSettled(stored.map(key => dependencies.photos!.delete(key)));
      }
    },
    /** Only administrators see a claim's photos, and only photos the claim lists. */
    async readPhoto(input: { businessId: string; claimId: string; photoId: string; actor: BusinessClaimActor }) {
      if (!input.actor.admin) throw new BusinessClaimError("authorization");
      assertIdentifiers(input.businessId, input.claimId, input.photoId, input.actor.id);
      const { ledger } = await dependencies.store.read(input.businessId);
      const photo = photosOf(ledger.claims.find(claim => claim.id === input.claimId)).find(candidate => candidate.id === input.photoId);
      if (!photo || !dependencies.photos) return null;
      const stored = await dependencies.photos.get(businessClaimPhotoKey(input.businessId, input.claimId, photo.id));
      return stored && { bytes: stored.bytes, mimeType: photo.mimeType };
    },
    async listPending(input: { actor: BusinessClaimActor }): Promise<PendingBusinessClaims[]> {
      if (!input.actor.admin) throw new BusinessClaimError("authorization");
      return (await dependencies.store.listPending()).map(({ businessId, ledger, business }) => {
        const contest = contestOf(ledger, business);
        return {
          businessId, title: business?.title ?? "", revision: ledger.revision,
          claims: ledger.claims.filter(isReviewable),
          phones: contest ? [] : business?.phones ?? [], ...(contest ? { contest } : {}),
        };
      });
    },
    async review(input: {
      businessId: string; claimId: string; expectedRevision: number; operationId: string; actor: BusinessClaimActor;
      outcome: unknown; verification?: unknown; reason?: unknown;
    }) {
      if (!input.actor.admin) throw new BusinessClaimError("authorization");
      assertIdentifiers(input.businessId, input.claimId, input.operationId, input.actor.id);
      if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 0) throw new BusinessClaimError("validation");
      const choice = parseDecision(input);
      let approvedOwner: string | undefined;
      let notices: BusinessClaimNotice[] = [];
      const ledger = await dependencies.store.transact(input.businessId, (ledger, business) => {
        const decided = decideClaim(ledger, business, { ...input, actorId: input.actor.id, at: dependencies.now(), choice });
        ({ approvedOwner, notices } = decided);
        return decided.change;
      });
      if (approvedOwner) dependencies.claimed?.({ businessId: input.businessId, ownerId: approvedOwner });
      await notifyAll(notices);
      return { revision: ledger.revision, status: choice.outcome };
    },
  };
}
