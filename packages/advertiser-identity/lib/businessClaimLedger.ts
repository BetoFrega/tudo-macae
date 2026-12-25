import { z } from "zod";
import { businessClaimPhotoTypes, recordedClaimVerifications, verificationFits, type BusinessClaimEvidence, type RecordedClaimEvidence, type RecordedClaimVerification } from "./businessClaimEvidence";
import { BusinessClaimError, contestVerificationMessage, fieldMessages } from "./businessClaimErrors";

export interface BusinessClaimReview {
  actorId: string;
  at: number;
  outcome: "approved" | "rejected";
  verification?: RecordedClaimVerification;
  reason?: string;
}

export interface BusinessClaim {
  id: string;
  claimantId: string;
  /** The submission that opened the claim; absent in claims stored without it. */
  operationId?: string;
  /** The claimant's verified account e-mail when they asked, for the reviewer to compare with public records. */
  claimantEmail: string;
  status: "pending" | "approved" | "rejected";
  /** Absent only when the proof is a WhatsApp message, which asks for no name. */
  responsibleName?: string;
  evidence: RecordedClaimEvidence;
  note?: string;
  submittedAt: number;
  review?: BusinessClaimReview;
}

/** A claim that waits for a reviewer: a person sent it with a name and a proof to check. */
export type ReviewableClaim = BusinessClaim & { responsibleName: string; evidence: BusinessClaimEvidence };

export function isReviewable(claim: BusinessClaim): claim is ReviewableClaim {
  return claim.status === "pending" && claim.evidence.kind !== "whatsapp" && claim.responsibleName !== undefined;
}

/** Every claim ever made for one Business; competing pending claims are a dispute the reviewer settles. */
export interface BusinessClaimLedger {
  revision: number;
  claims: BusinessClaim[];
  /**
   * The phones the Business published when its first claim was approved, kept for the reviewer of a contest:
   * the owner can change the page's phones, so a call to the current ones could reach whoever took the page.
   */
  publishedPhones?: string[];
}

export interface ClaimedBusiness {
  title: string;
  claimable: boolean;
  /** The account that owns the Business; absent while it is claimable. */
  ownerId?: string;
  phones: string[];
}

export interface BusinessClaimAudit {
  actorId: string;
  businessId: string;
  claimId: string;
  claimantId: string;
  outcome: "approved" | "rejected";
  verification?: RecordedClaimVerification;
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

/** A pending claim against a Business that a claim already transferred: the reviewer sees who holds it and what to call. */
export interface BusinessClaimContest {
  ownerEmail: string;
  publishedPhones: string[];
}

/** Above this, a Business is being flooded; the reviewer must settle the open dispute first. */
export const maxPendingClaimsPerBusiness = 20;
export const competingClaimApprovedReason = "Outro pedido foi aprovado para este negócio.";

export function latestOf(ledger: BusinessClaimLedger, claimantId: string) {
  return ledger.claims.filter(claim => claim.claimantId === claimantId).at(-1);
}

/**
 * The approved claim that gave the current owner the Business. Only a Business a claim transferred can be contested,
 * and only while that claim's account still owns it; an administrative ownership change ends the claim's reach.
 */
export function owningClaim(ledger: BusinessClaimLedger, business: ClaimedBusiness | null) {
  if (!business || business.claimable || !business.ownerId) return undefined;
  const approved = ledger.claims.filter(claim => claim.status === "approved").sort((left, right) => (left.review?.at ?? 0) - (right.review?.at ?? 0)).at(-1);
  return approved?.claimantId === business.ownerId ? approved : undefined;
}

export function contestOf(ledger: BusinessClaimLedger, business: ClaimedBusiness | null): BusinessClaimContest | undefined {
  const owning = owningClaim(ledger, business);
  return owning && { ownerEmail: owning.claimantEmail, publishedPhones: ledger.publishedPhones ?? [] };
}

/** A decision someone must hear about, sent after the commit: claimants hear their outcome; a contested owner hears of the contest and its end; administrators hear of each new request so it waits in the review queue for as little time as possible. */
export type BusinessClaimNotice = {
  businessId: string;
  businessTitle: string;
} & (
  | { claimantEmail: string; outcome: "approved" | "rejected"; reason?: string }
  | { ownerEmail: string; outcome: "contested" | "kept" | "lost" }
  | { audience: "administrators"; claimId: string; outcome: "claim_opened" | "contest_opened" }
);

/** Adds `claim` to the ledger, or keeps the claimant's pending request. A Business a claim transferred takes claims only as contests. */
export function admitClaim(ledger: BusinessClaimLedger, business: ClaimedBusiness | null, input: { businessId: string; claim: BusinessClaim; contestsOpen: boolean }) {
  const owning = contestedClaim(ledger, business, input.contestsOpen);
  if (business!.ownerId === input.claim.claimantId) throw new BusinessClaimError("owner");
  // A repeated submission keeps the request already under review.
  if (latestOf(ledger, input.claim.claimantId)?.status === "pending") return { change: { ledger }, created: false, notices: [] };
  if (ledger.claims.filter(claim => claim.status === "pending").length >= maxPendingClaimsPerBusiness)
    throw new BusinessClaimError("limit");
  // The owner hears of every contest, so a legitimate owner can answer the reviewer's call.
  const subject = { businessId: input.businessId, businessTitle: business!.title };
  const notices: BusinessClaimNotice[] = [
    ...(owning ? [{ ...subject, ownerEmail: owning.claimantEmail, outcome: "contested" as const }] : []),
    { ...subject, audience: "administrators", claimId: input.claim.id, outcome: owning ? "contest_opened" : "claim_opened" },
  ];
  const change: BusinessClaimChange = { ledger: { ...ledger, revision: ledger.revision + 1, claims: [...ledger.claims, input.claim] } };
  return { change, created: true, notices };
}

/** A claimable Business takes claims; one a claim transferred takes them only as contests, once released. Returns the contested claim. */
function contestedClaim(ledger: BusinessClaimLedger, business: ClaimedBusiness | null, contestsOpen: boolean) {
  if (business?.claimable === true) return undefined;
  const owning = contestsOpen ? owningClaim(ledger, business) : undefined;
  if (!owning) throw new BusinessClaimError("not_claimable");
  return owning;
}

type Choice = { outcome: "approved"; verification: RecordedClaimVerification } | { outcome: "rejected"; reason: string };
interface Decision { businessId: string; claimId: string; expectedRevision: number; operationId: string; actorId: string; at: number; choice: Choice }

/** Settles one pending claim. Approving transfers the Business and rejects every competing claim; in a contest the owner hears the end. */
export function decideClaim(ledger: BusinessClaimLedger, business: ClaimedBusiness | null, input: Decision) {
  if (ledger.revision !== input.expectedRevision) throw new BusinessClaimError("conflict");
  const claim = ledger.claims.find(candidate => candidate.id === input.claimId);
  if (claim?.status !== "pending") throw new BusinessClaimError("conflict");
  const owning = owningClaim(ledger, business);
  const base = { actorId: input.actorId, at: input.at };
  const audit = { ...base, businessId: input.businessId, claimId: claim.id, claimantId: claim.claimantId, operationId: input.operationId };
  const notice = (target: BusinessClaim, outcome: "approved" | "rejected", reason?: string): BusinessClaimNotice => ({
    businessId: input.businessId, businessTitle: business?.title ?? "", claimantEmail: target.claimantEmail, outcome, ...(reason ? { reason } : {}),
  });
  const ownerNotice = (outcome: "kept" | "lost"): BusinessClaimNotice[] => owning
    ? [{ businessId: input.businessId, businessTitle: business?.title ?? "", ownerEmail: owning.claimantEmail, outcome }]
    : [];
  const { choice } = input;
  if (choice.outcome === "rejected") {
    const review: BusinessClaimReview = { ...base, outcome: "rejected", reason: choice.reason };
    const change: BusinessClaimChange = {
      ledger: { ...ledger, revision: ledger.revision + 1, claims: ledger.claims.map(candidate => candidate.id === claim.id ? { ...candidate, status: "rejected", review } : candidate) },
      audit: { ...audit, outcome: "rejected", reason: choice.reason, rejectedCompetingClaims: [] },
    };
    return { change, notices: [notice(claim, "rejected", choice.reason), ...ownerNotice("kept")], approvedOwner: undefined };
  }
  const pendingClaims = ledger.claims.filter(other => other.status === "pending").length;
  if (!verificationFits(choice.verification, claim, { pendingClaims, contest: Boolean(owning) }))
    throw new BusinessClaimError("validation", { verification: owning ? contestVerificationMessage : fieldMessages.verification });
  if (business?.claimable !== true && !owning) throw new BusinessClaimError("not_claimable");
  const competing = ledger.claims.filter(candidate => candidate.status === "pending" && candidate.id !== claim.id);
  const claims = ledger.claims.map((candidate): BusinessClaim => {
    if (candidate.id === claim.id) return { ...candidate, status: "approved", review: { ...base, outcome: "approved", verification: choice.verification } };
    if (candidate.status === "pending") return { ...candidate, status: "rejected", review: { ...base, outcome: "rejected", reason: competingClaimApprovedReason } };
    return candidate;
  });
  const change: BusinessClaimChange = {
    ledger: { revision: ledger.revision + 1, claims, ...keptPhones(ledger, business!, Boolean(owning)) },
    transfer: { ownerId: claim.claimantId },
    audit: { ...audit, outcome: "approved", verification: choice.verification, rejectedCompetingClaims: competing.map(candidate => candidate.id) },
  };
  const notices = [notice(claim, "approved"), ...competing.map(candidate => notice(candidate, "rejected", competingClaimApprovedReason)), ...ownerNotice("lost")];
  return { change, notices, approvedOwner: claim.claimantId };
}

/**
 * The first transfer keeps the phones the catalog published; later contests call those, never ones an owner set.
 * A Business transferred before phones were kept has none to keep: its owner's phones prove nothing in a contest.
 */
function keptPhones(ledger: BusinessClaimLedger, business: ClaimedBusiness, contest: boolean) {
  if (ledger.publishedPhones) return { publishedPhones: ledger.publishedPhones };
  return contest ? {} : { publishedPhones: business.phones };
}

const review = z.object({
  actorId: z.string(), at: z.number(), outcome: z.enum(["approved", "rejected"]),
  verification: z.enum(recordedClaimVerifications).optional(), reason: z.string().optional(),
});
export const businessClaimLedgerSchema = z.object({
  revision: z.number().int().nonnegative(),
  claims: z.array(z.object({
    id: z.string(), claimantId: z.string(), operationId: z.string().optional(), claimantEmail: z.string(), status: z.enum(["pending", "approved", "rejected"]),
    responsibleName: z.string().optional(), evidence: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("cnpj"), cnpj: z.string() }),
      z.object({ kind: z.literal("photos"), photos: z.array(z.object({ id: z.string(), mimeType: z.enum(businessClaimPhotoTypes) })) }),
      z.object({ kind: z.literal("whatsapp") }),
    ]),
    note: z.string().optional(), submittedAt: z.number(), review: review.optional(),
  })),
  publishedPhones: z.array(z.string()).optional(),
});
