import { z } from "zod";
import {
  businessClaimPhotoKey, businessClaimPhotosSchema, businessClaimPhotoTypes, businessClaimVerifications, normalizeCnpj, photosOf, storeBusinessClaimPhotos, verificationFits,
  type BusinessClaimEvidence, type BusinessClaimPhotoStore, type BusinessClaimPhotoType, type BusinessClaimVerification,
} from "./businessClaimEvidence";
import { BusinessClaimError, fieldMessages, type BusinessClaimField, type BusinessClaimFieldErrors } from "./businessClaimErrors";

export interface BusinessClaimReview {
  actorId: string;
  at: number;
  outcome: "approved" | "rejected";
  verification?: BusinessClaimVerification;
  reason?: string;
}

export interface BusinessClaim {
  id: string;
  claimantId: string;
  /** The claimant's verified account e-mail when they asked, for the reviewer to compare with public records. */
  claimantEmail: string;
  status: "pending" | "approved" | "rejected";
  responsibleName: string;
  evidence: BusinessClaimEvidence;
  note?: string;
  submittedAt: number;
  review?: BusinessClaimReview;
}

/** Every claim ever made for one Business; competing pending claims are a dispute the reviewer settles. */
export interface BusinessClaimLedger {
  revision: number;
  claims: BusinessClaim[];
}

export interface ClaimedBusiness {
  title: string;
  claimable: boolean;
}

export interface BusinessClaimAudit {
  actorId: string;
  businessId: string;
  claimId: string;
  claimantId: string;
  outcome: "approved" | "rejected";
  verification?: BusinessClaimVerification;
  reason?: string;
  rejectedCompetingClaims: string[];
  at: number;
  operationId: string;
}

export interface BusinessClaimChange {
  ledger: BusinessClaimLedger;
  /** Present only on approval: the Business becomes owned by this account in the same commit. */
  transfer?: { ownerId: string };
  audit?: BusinessClaimAudit;
}

export interface PendingBusinessClaims {
  businessId: string;
  title: string;
  revision: number;
  claims: BusinessClaim[];
}

export interface BusinessClaimStore {
  read(businessId: string): Promise<{ ledger: BusinessClaimLedger; business: ClaimedBusiness | null }>;
  /** Applies `change` atomically with the Business it reads; a thrown error commits nothing. */
  transact(businessId: string, change: (ledger: BusinessClaimLedger, business: ClaimedBusiness | null) => BusinessClaimChange): Promise<BusinessClaimLedger>;
  listPending(): Promise<PendingBusinessClaims[]>;
}

export interface BusinessClaimActor {
  id: string;
  admin: boolean;
  /** Read from the account by the server, never from the request. */
  email?: string;
  emailVerified?: boolean;
}

/** Above this, a Business is being flooded; the reviewer must settle the open dispute first. */
export const maxPendingClaimsPerBusiness = 20;
export const competingClaimApprovedReason = "Outro pedido foi aprovado para este negócio.";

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

function assertIdentifiers(...values: unknown[]) {
  if (values.some(value => !identifier.safeParse(value).success)) throw new BusinessClaimError("validation");
}

/** What the claimant may see of their own request: never another claimant's data. */
export interface OwnBusinessClaim {
  status: BusinessClaim["status"];
  submittedAt: number;
  reason?: string;
}

function ownView(claim: BusinessClaim | undefined): OwnBusinessClaim | null {
  if (!claim) return null;
  return {
    status: claim.status, submittedAt: claim.submittedAt,
    ...(claim.status === "rejected" && claim.review?.reason ? { reason: claim.review.reason } : {}),
  };
}

function latestOf(ledger: BusinessClaimLedger, claimantId: string) {
  return ledger.claims.filter(claim => claim.claimantId === claimantId).at(-1);
}

/** A decision the claimant must hear about, sent after the review commits. */
export interface BusinessClaimNotice {
  businessId: string;
  businessTitle: string;
  claimantEmail: string;
  outcome: "approved" | "rejected";
  reason?: string;
}

export function createBusinessClaims(dependencies: {
  store: BusinessClaimStore;
  /** Absent, claims with photos are refused as unavailable; CNPJ claims keep working. */
  photos?: BusinessClaimPhotoStore;
  now: () => number;
  newId: () => string;
  /** Called after an approval commits, with the account that now owns the Business. */
  claimed?: (event: { businessId: string; ownerId: string }) => void;
  /** Delivery failures must not undo the committed review; the caller reports them. */
  notify?: (notices: BusinessClaimNotice[]) => Promise<void>;
}) {
  return {
    async readOwn(input: { businessId: string; actor: BusinessClaimActor }) {
      assertIdentifiers(input.businessId, input.actor.id);
      const { ledger, business } = await dependencies.store.read(input.businessId);
      return { claimable: business?.claimable === true, claim: ownView(latestOf(ledger, input.actor.id)) };
    },
    async submit(input: { businessId: string; actor: BusinessClaimActor; responsibleName: unknown; cnpj?: unknown; photos?: unknown; note?: unknown }) {
      assertIdentifiers(input.businessId, input.actor.id);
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
      try {
        const ledger = await dependencies.store.transact(input.businessId, (ledger, business) => {
          created = false;
          if (business?.claimable !== true) throw new BusinessClaimError("not_claimable");
          // A repeated submission keeps the request already under review.
          if (latestOf(ledger, input.actor.id)?.status === "pending") return { ledger };
          if (ledger.claims.filter(claim => claim.status === "pending").length >= maxPendingClaimsPerBusiness)
            throw new BusinessClaimError("limit");
          const claim: BusinessClaim = {
            id: claimId, claimantId: input.actor.id, claimantEmail, status: "pending",
            responsibleName: value.responsibleName, evidence,
            ...(value.note ? { note: value.note } : {}), submittedAt: dependencies.now(),
          };
          created = true;
          return { ledger: { revision: ledger.revision + 1, claims: [...ledger.claims, claim] } };
        });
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
    async listPending(input: { actor: BusinessClaimActor }) {
      if (!input.actor.admin) throw new BusinessClaimError("authorization");
      return dependencies.store.listPending();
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
        approvedOwner = undefined;
        notices = [];
        if (ledger.revision !== input.expectedRevision) throw new BusinessClaimError("conflict");
        const claim = ledger.claims.find(candidate => candidate.id === input.claimId);
        if (claim?.status !== "pending") throw new BusinessClaimError("conflict");
        if (choice.outcome === "approved" && !verificationFits(choice.verification, claim, ledger.claims.filter(other => other.status === "pending").length))
          throw new BusinessClaimError("validation", { verification: fieldMessages.verification });
        const at = dependencies.now();
        const base = { actorId: input.actor.id, at };
        const notice = (target: BusinessClaim, outcome: BusinessClaimNotice["outcome"], reason?: string): BusinessClaimNotice => ({
          businessId: input.businessId, businessTitle: business?.title ?? "", claimantEmail: target.claimantEmail, outcome, ...(reason ? { reason } : {}),
        });
        if (choice.outcome === "rejected") {
          notices = [notice(claim, "rejected", choice.reason)];
          const review: BusinessClaimReview = { ...base, outcome: "rejected", reason: choice.reason };
          return {
            ledger: { revision: ledger.revision + 1, claims: ledger.claims.map(candidate => candidate.id === claim.id ? { ...candidate, status: "rejected", review } : candidate) },
            audit: { ...base, businessId: input.businessId, claimId: claim.id, claimantId: claim.claimantId, outcome: "rejected", reason: choice.reason, rejectedCompetingClaims: [], operationId: input.operationId },
          };
        }
        if (business?.claimable !== true) throw new BusinessClaimError("not_claimable");
        const competing = ledger.claims.filter(candidate => candidate.status === "pending" && candidate.id !== claim.id);
        const claims = ledger.claims.map((candidate): BusinessClaim => {
          if (candidate.id === claim.id) return { ...candidate, status: "approved", review: { ...base, outcome: "approved", verification: choice.verification } };
          if (candidate.status === "pending") return { ...candidate, status: "rejected", review: { ...base, outcome: "rejected", reason: competingClaimApprovedReason } };
          return candidate;
        });
        approvedOwner = claim.claimantId;
        notices = [notice(claim, "approved"), ...competing.map(candidate => notice(candidate, "rejected", competingClaimApprovedReason))];
        return {
          ledger: { revision: ledger.revision + 1, claims },
          transfer: { ownerId: claim.claimantId },
          audit: { ...base, businessId: input.businessId, claimId: claim.id, claimantId: claim.claimantId, outcome: "approved", verification: choice.verification, rejectedCompetingClaims: competing.map(candidate => candidate.id), operationId: input.operationId },
        };
      });
      if (approvedOwner) dependencies.claimed?.({ businessId: input.businessId, ownerId: approvedOwner });
      if (notices.length > 0) await dependencies.notify?.(notices);
      return { revision: ledger.revision, status: choice.outcome };
    },
  };
}

const review = z.object({
  actorId: z.string(), at: z.number(), outcome: z.enum(["approved", "rejected"]),
  verification: z.enum(businessClaimVerifications).optional(), reason: z.string().optional(),
});
export const businessClaimLedgerSchema = z.object({
  revision: z.number().int().nonnegative(),
  claims: z.array(z.object({
    id: z.string(), claimantId: z.string(), claimantEmail: z.string(), status: z.enum(["pending", "approved", "rejected"]),
    responsibleName: z.string(), evidence: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("cnpj"), cnpj: z.string() }),
      z.object({ kind: z.literal("photos"), photos: z.array(z.object({ id: z.string(), mimeType: z.enum(businessClaimPhotoTypes) })) }),
    ]),
    note: z.string().optional(), submittedAt: z.number(), review: review.optional(),
  })),
});
