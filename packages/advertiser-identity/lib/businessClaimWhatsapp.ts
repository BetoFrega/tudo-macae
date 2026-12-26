import { z } from "zod";
import { BusinessClaimError } from "./businessClaimErrors";
import { decideClaim, latestOf, type BusinessClaim, type BusinessClaimChange, type BusinessClaimLedger, type BusinessClaimNotice, type ClaimedBusiness } from "./businessClaimLedger";
import { assertIdentifiers, type BusinessClaimActor } from "./businessClaims";
import { publishedWhatsappNumber, whatsappSenderNumber } from "./whatsappNumber";

/** Conflicts that stop the automatic transfer; only a reviewer settles them. */
export const whatsappClaimSuspensions = ["shared_number", "contact_changed", "competing_claim"] as const;
export type WhatsappClaimSuspension = typeof whatsappClaimSuspensions[number];

/** A message with the request's code that proves nothing; the request keeps waiting for a valid one. */
export const whatsappClaimProblems = ["other_number", "unidentified_sender", "edited_message"] as const;
export type WhatsappClaimProblem = typeof whatsappClaimProblems[number];

/** One account's request for one Business. A transfer removes it, so a redelivered message finds nothing to repeat. */
export const whatsappClaimRequestSchema = z.object({
  businessId: z.string(), claimantId: z.string(),
  /** The exact text the person must send. It names the account and the page, so nobody confirms without reading what they grant. */
  message: z.string(),
  /** Comparable WhatsApp numbers the page published when the request started. */
  numbers: z.array(z.string()),
  startedAt: z.number(), expiresAt: z.number(),
  /** Names the start that opened the request; the claim a message approves keeps it, so the browser finds its draft. */
  operationId: z.string().optional(),
  suspension: z.enum(whatsappClaimSuspensions).optional(),
  problem: z.enum(whatsappClaimProblems).optional(),
});
export type WhatsappClaimRequest = z.infer<typeof whatsappClaimRequestSchema>;

export interface WhatsappClaimState {
  request: WhatsappClaimRequest | null;
  ledger: BusinessClaimLedger;
  business: ClaimedBusiness | null;
  /** Whether the Business has a public page now. */
  published: boolean;
  /** The page's contacts marked as WhatsApp, as stored. */
  whatsapps: string[];
}

export interface WhatsappClaimChange {
  /** `null` removes the request. */
  request: WhatsappClaimRequest | null;
  claim?: BusinessClaimChange;
}

export interface WhatsappClaimStore {
  readRequest(reference: string): Promise<WhatsappClaimRequest | null>;
  read(businessId: string, reference: string): Promise<WhatsappClaimState>;
  /**
   * Applies `change` atomically with everything it reads; `undefined` or a thrown error commits nothing.
   * `publishedElsewhere` tells whether another page has this comparable number among its contacts.
   */
  transact(
    businessId: string, reference: string,
    change: (state: WhatsappClaimState, publishedElsewhere: (number: string) => Promise<boolean>) => Promise<WhatsappClaimChange | undefined>,
  ): Promise<void>;
}

export type WhatsappClaimEvent = { businessId: string; claimantId: string } & (
  | { name: "started" | "confirmed" }
  | { name: "suspended"; reason: WhatsappClaimSuspension }
);

/** What the claimant sees. `numbers` is empty when the page has no WhatsApp to confirm with. */
export interface WhatsappClaimView {
  owner: boolean;
  /** `false` once an account holds the page or it left the site; then there is nothing to confirm. */
  claimable: boolean;
  numbers: string[];
  request:
    | { status: "waiting"; message: string; expiresAt: number; problem?: WhatsappClaimProblem }
    | { status: "suspended"; reason: WhatsappClaimSuspension }
    | { status: "expired" }
    | null;
}

/** The view with our number, country code included, that receives the message; `null` while the path is not offered. */
export type OfferedWhatsappClaim = (WhatsappClaimView & { receiver: string }) | null;

export type WhatsappMessageOutcome = "ignored" | "unknown" | "unavailable" | "expired" | "waiting" | "suspended" | "confirmed";

/** Why a person who had the WhatsApp path asked for a review instead. */
export type WhatsappClaimReviewReason = WhatsappClaimSuspension | WhatsappClaimProblem | "no_whatsapp" | "other_proof";

/** Actor of the transfers a WhatsApp message confirmed; no account has this id. */
export const whatsappConfirmationActorId = "whatsapp-confirmation";
export const whatsappClaimLifetimeMs = 60 * 60 * 1000;
/** When a request that confirmed nothing may be deleted, counted from its start. The Privacy Policy promises 30 days at most, so the last one is left for the hourly runs to finish. */
export const whatsappClaimRetentionMs = 29 * 24 * 60 * 60 * 1000;

/** `sender` is comparable, or `null` when WhatsApp gave no Brazilian number. */
type ReceivedMessage = { code: string; text: string; sender: string | null; email: string };
type Decision = { outcome: WhatsappMessageOutcome; change?: WhatsappClaimChange; suspension?: WhatsappClaimSuspension | undefined; notices?: BusinessClaimNotice[] };

const codePattern = /\bTM-([0-9a-f]{16})-[0-9a-f]{8}\b/u;
/** Whether a message is about a request, open or not; nothing outside the claim may keep it. */
export const carriesClaimCode = (text: string) => codePattern.test(text);

function maskedEmail(email: string) {
  const at = email.lastIndexOf("@");
  return `${email.slice(0, Math.min(2, at - 1) || 1)}***${email.slice(at)}`;
}

const plainText = (value: string) => value.normalize("NFC").replace(/\s+/gu, " ").trim();

const comparable = (whatsapps: string[]) => [...new Set(whatsapps.flatMap(value => publishedWhatsappNumber(value) ?? []))].sort();

const sameNumbers = (left: string[], right: string[]) => left.length === right.length && left.every((number, index) => number === right[index]);

const isOpen = (state: WhatsappClaimState) => state.business?.claimable === true && state.published;

const hasCompetingClaim = (ledger: BusinessClaimLedger, claimantId: string) =>
  ledger.claims.some(claim => claim.status === "pending" && claim.claimantId !== claimantId);

function viewOf(state: WhatsappClaimState, claimantId: string, now: number): WhatsappClaimView {
  const { request } = state;
  const owner = state.business?.ownerId === claimantId;
  if (!isOpen(state)) return { owner, claimable: false, numbers: [], request: null };
  const page = { owner, claimable: true, numbers: state.whatsapps.filter(value => publishedWhatsappNumber(value)) };
  if (!request) return { ...page, request: null };
  if (now >= request.expiresAt) return { ...page, request: { status: "expired" } };
  if (request.suspension) return { ...page, request: { status: "suspended", reason: request.suspension } };
  return { ...page, request: { status: "waiting", message: request.message, expiresAt: request.expiresAt, ...(request.problem ? { problem: request.problem } : {}) } };
}

export function whatsappClaimReviewReason({ request, numbers }: WhatsappClaimView): WhatsappClaimReviewReason {
  if (request?.status === "suspended") return request.reason;
  if (request?.status === "waiting" && request.problem) return request.problem;
  return numbers.length > 0 ? "other_proof" : "no_whatsapp";
}

function confirmedEmail({ email, emailVerified }: BusinessClaimActor) {
  if (emailVerified !== true || !email) throw new BusinessClaimError("unverified_email");
  return email;
}

/**
 * Transfers a claimable Business to the account whose request its published WhatsApp confirms: the person sends a message
 * and the page changes hands without a reviewer. Anything that leaves doubt about who may hold the page suspends the request.
 */
export function createWhatsappBusinessClaims(dependencies: {
  store: WhatsappClaimStore;
  /** The claimant's account when the message arrives; `null` when it can no longer own a page. */
  account(claimantId: string): Promise<{ email: string } | null>;
  now(): number;
  newId(): string;
  /** Hex digest of at least 16 characters. */
  digest(value: string): string;
  observe?: (event: WhatsappClaimEvent) => void;
  notify?: (notices: BusinessClaimNotice[]) => Promise<void>;
}) {
  const { store, now } = dependencies;
  const referenceOf = (businessId: string, claimantId: string) => dependencies.digest(JSON.stringify([businessId, claimantId])).slice(0, 16);

  function messageFor(reference: string, title: string, email: string) {
    const code = `TM-${reference}-${dependencies.newId().replace(/\W/gu, "").slice(0, 8)}`;
    return `Confirmo que a conta ${maskedEmail(email)} pode administrar a página "${plainText(title)}" no Tudo Macaé. Código: ${code}`;
  }

  /** The conflict that stops a transfer to `claimantId` confirmed by any of `numbers`. */
  async function conflict(state: WhatsappClaimState, claimantId: string, numbers: string[], publishedElsewhere: (number: string) => Promise<boolean>): Promise<WhatsappClaimSuspension | undefined> {
    if (hasCompetingClaim(state.ledger, claimantId)) return "competing_claim";
    const shared = await Promise.all(numbers.map(publishedElsewhere));
    return shared.every(Boolean) ? "shared_number" : undefined;
  }

  function approval(state: WhatsappClaimState, request: WhatsappClaimRequest, email: string) {
    const { ledger, business } = state;
    const at = now();
    const pending = latestOf(ledger, request.claimantId);
    const claim: BusinessClaim = pending?.status === "pending"
      ? pending
      : { id: dependencies.newId(), claimantId: request.claimantId, claimantEmail: email, status: "pending", evidence: { kind: "whatsapp" }, submittedAt: request.startedAt, ...(request.operationId ? { operationId: request.operationId } : {}) };
    const claims = pending === claim ? ledger.claims : [...ledger.claims, claim];
    return decideClaim({ ...ledger, claims }, business, {
      businessId: request.businessId, claimId: claim.id, expectedRevision: ledger.revision, operationId: dependencies.newId(),
      actorId: whatsappConfirmationActorId, at, choice: { outcome: "approved", verification: "published_whatsapp_message" },
    });
  }

  /** Why a message with this code cannot be judged at all; nothing changes. */
  function refusal(state: WhatsappClaimState, code: string): WhatsappMessageOutcome | undefined {
    const { request } = state;
    // A code from an earlier request, or from one that already transferred the page.
    if (!request?.message.endsWith(code)) return "unknown";
    if (!isOpen(state)) return "unavailable";
    if (now() >= request.expiresAt) return "expired";
    return request.suspension ? "suspended" : undefined;
  }

  /** What keeps a judged message from confirming: a defect of the message itself, or doubt about who holds the page. */
  async function obstacle(state: WhatsappClaimState, request: WhatsappClaimRequest, message: ReceivedMessage, publishedElsewhere: (number: string) => Promise<boolean>): Promise<Pick<WhatsappClaimRequest, "problem" | "suspension"> | undefined> {
    if (plainText(message.text) !== plainText(request.message)) return { problem: "edited_message" };
    if (!message.sender) return { problem: "unidentified_sender" };
    if (!sameNumbers(comparable(state.whatsapps), request.numbers)) return { suspension: "contact_changed" };
    if (!request.numbers.includes(message.sender)) return { problem: "other_number" };
    const suspension = await conflict(state, request.claimantId, [message.sender], publishedElsewhere);
    return suspension && { suspension };
  }

  async function decide(state: WhatsappClaimState, message: ReceivedMessage, publishedElsewhere: (number: string) => Promise<boolean>): Promise<Decision> {
    const refused = refusal(state, message.code);
    if (refused) return { outcome: refused };
    const request = state.request!;
    const found = await obstacle(state, request, message, publishedElsewhere);
    if (found) return { outcome: found.suspension ? "suspended" : "waiting", change: { request: { ...request, ...found } }, suspension: found.suspension };
    const { change, notices } = approval(state, request, message.email);
    return { outcome: "confirmed", change: { request: null, claim: change }, notices };
  }

  /** Runs after the commit, so nothing is reported or e-mailed for a decision that was not saved. */
  async function announce({ outcome, suspension, notices }: Decision, event: { businessId: string; claimantId: string }) {
    if (suspension) dependencies.observe?.({ ...event, name: "suspended", reason: suspension });
    if (outcome === "confirmed") dependencies.observe?.({ ...event, name: "confirmed" });
    if (notices) await dependencies.notify?.(notices);
  }

  return {
    async readOwn(input: { businessId: string; actor: BusinessClaimActor }): Promise<WhatsappClaimView> {
      assertIdentifiers(input.businessId, input.actor.id);
      return viewOf(await store.read(input.businessId, referenceOf(input.businessId, input.actor.id)), input.actor.id, now());
    },

    /** A request still open is returned as it is, so reopening the page never invalidates a message already sent. */
    async start(input: { businessId: string; operationId?: string | undefined; actor: BusinessClaimActor }): Promise<WhatsappClaimView> {
      const { businessId, operationId, actor } = input;
      assertIdentifiers(...[businessId, actor.id, operationId].filter(value => value !== undefined));
      const email = confirmedEmail(actor);
      const reference = referenceOf(businessId, actor.id);
      const named = operationId ? { operationId } : {};
      let created: WhatsappClaimRequest | undefined;
      let view: WhatsappClaimView | undefined;
      await store.transact(businessId, reference, async (state, publishedElsewhere) => {
        created = undefined;
        if (state.business?.ownerId === actor.id) throw new BusinessClaimError("owner");
        if (!isOpen(state)) throw new BusinessClaimError("not_claimable");
        const numbers = comparable(state.whatsapps);
        const startedAt = now();
        if (numbers.length > 0 && !(state.request && startedAt < state.request.expiresAt)) {
          const suspension = await conflict(state, actor.id, numbers, publishedElsewhere);
          created = {
            businessId, claimantId: actor.id, message: messageFor(reference, state.business!.title, email), numbers,
            startedAt, expiresAt: startedAt + whatsappClaimLifetimeMs, ...(suspension ? { suspension } : {}), ...named,
          };
        }
        view = viewOf({ ...state, request: created ?? state.request }, actor.id, startedAt);
        return created && { request: created };
      });
      if (created) {
        const subject = { businessId, claimantId: actor.id };
        dependencies.observe?.({ ...subject, name: "started" });
        if (created.suspension) dependencies.observe?.({ ...subject, name: "suspended", reason: created.suspension });
      }
      return view!;
    },

    /** `sender` is the number WhatsApp identified; the caller has already proved the message came from Meta to our number. */
    async receive(input: { text: string; sender: string | undefined }): Promise<WhatsappMessageOutcome> {
      const [code, reference] = codePattern.exec(input.text) ?? [];
      if (!code || !reference) return "ignored";
      const known = await store.readRequest(reference);
      if (!known) return "unknown";
      const { businessId, claimantId } = known;
      const account = await dependencies.account(claimantId);
      if (!account) return "unavailable";

      let decided: Decision = { outcome: "unknown" };
      await store.transact(businessId, reference, async (state, publishedElsewhere) => {
        decided = await decide(state, { code, text: input.text, sender: whatsappSenderNumber(input.sender), email: account.email }, publishedElsewhere);
        return decided.change;
      });
      await announce(decided, { businessId, claimantId });
      return decided.outcome;
    },
  };
}
