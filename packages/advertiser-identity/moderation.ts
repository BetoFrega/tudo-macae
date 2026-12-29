import type { ModerationHide, ModerationRule } from "@tudomacae/ads/types";
import { isPublicAdProfileId } from "@tudomacae/ads/publicDiscovery";
import { publicationIdentifier } from "@tudomacae/ads/validation";
import { z } from "zod";
import type { ActivityArea } from "./model";

export type ModerationTargetKind = "business" | "ad";
export const moderationOutcomes = ["forbidden", "not-found", "personal", "not-hidden", "review-pending", "changed", "unavailable", "unverified", "limit"] as const;
export type ModerationOutcome = typeof moderationOutcomes[number];

export class ModerationError extends Error {
  constructor(public readonly code: ModerationOutcome) {
    super({
      "forbidden": "Você não pode fazer esta operação.",
      "not-found": "Publicação não encontrada. Atualize a página.",
      "personal": "Só Negócios e Anúncios podem ser ocultados. Oculte os anúncios deste perfil um a um.",
      "not-hidden": "Esta publicação não está mais oculta. Atualize a página.",
      "review-pending": "Seu pedido de revisão já está em análise.",
      "unavailable": "Esta função não está disponível agora.",
      "unverified": "Confirme seu e-mail para enviar com identificação.",
      "limit": "Você já enviou muitas denúncias. Tente de novo mais tarde.",
      "changed": "Esta publicação mudou, ou outro administrador já decidiu. Atualize a página.",
    }[code]);
    this.name = "ModerationError";
  }
}

/** Section 4 of the Terms, a removal the Negócio itself asked for, or a legal duty. The owner reads these labels. */
export const moderationRules: Record<ModerationRule, string> = {
  illegal: "Itens ilegais ou perigosos",
  adult: "Conteúdo adulto ou erótico",
  rights: "Material que viola direitos de outras pessoas",
  misleading: "Informações falsas ou enganosas",
  not_genuine: "Oferta que não é real ou não é de interesse de Macaé e região",
  removal_request: "Correção ou retirada pedida pelo negócio",
  legal_order: "Cumprimento da lei ou de ordem de autoridade",
};
export const moderationReasonLimit = 500;
export const moderationReviewLimit = 1000;
const targetIdentifiers: Record<ModerationTargetKind, z.ZodType<string>> = { ad: publicationIdentifier, business: z.string().refine(isPublicAdProfileId) };
/** Each kind follows the identifier that its public page accepts: an Anúncio may have one that a Negócio may not. */
export const isModerationTargetId = (kind: ModerationTargetKind, id: unknown): id is string => targetIdentifiers[kind].safeParse(id).success;
/** Matches the identifier against either kind, because the schemas below extend this one; content that does not exist is refused when it is read. */
export const moderationTargetSchema = z.object({ kind: z.enum(["business", "ad"]), id: z.string().refine(id => isModerationTargetId("ad", id) || isModerationTargetId("business", id), "Identificador inválido.") });
export const moderationDecisionSchema = moderationTargetSchema.extend({
  reason: z.string().trim().min(1, "Informe o motivo.").max(moderationReasonLimit, `Use até ${moderationReasonLimit} caracteres no motivo.`),
});
export const moderationHideSchema = moderationDecisionSchema.extend({
  rule: z.enum(Object.keys(moderationRules) as [ModerationRule, ...ModerationRule[]], "Escolha a regra."),
  withholdNotice: z.boolean().default(false),
});
export const moderationReviewSchema = moderationTargetSchema.extend({
  message: z.string().trim().min(1, "Explique por que a publicação deve voltar.").max(moderationReviewLimit, `Use até ${moderationReviewLimit} caracteres.`),
});
export type ModerationDecisionInput = z.input<typeof moderationDecisionSchema>;
export type ModerationHideInput = z.input<typeof moderationHideSchema>;
export type ModerationTargetInput = z.input<typeof moderationTargetSchema>;
export type ModerationReviewInput = z.input<typeof moderationReviewSchema>;

export interface ModerationTarget {
  title: string;
  /** Absent for a claimable Negócio: nobody can be told. */
  ownerId?: string;
  personal: boolean;
  moderation?: ModerationHide;
  /** The Negócio itself, or the identity an ad belongs to. */
  profileId?: string;
  /** The hide of the Negócio an ad belongs to. Never copied to the ad: what it forbids telling ends with it. */
  businessModeration?: ModerationHide;
  /** The owner keeps the Negócio, or the identity an ad belongs to, in the trash. */
  trashed?: true;
  /** Where the public lists the target. */
  areas: ActivityArea[];
}
export type ModerationOperation = "hide" | "restore" | "keep" | "request_review" | "delete" | "close_reports";
export interface ModerationAudit {
  operation: ModerationOperation;
  actorId: string;
  targetKind: ModerationTargetKind;
  targetId: string;
  title: string;
  reason: string;
  /** The public photos that a restoration showed. */
  photos?: string[];
  /** The rule a hide applied. */
  rule?: ModerationRule;
  /** False when the content has no owner account or the law forbids telling the owner. */
  ownerNotified: boolean;
  noticeWithheld?: true;
  at: number;
}
/** The intimate-content report behind a preventive hide. */
export interface PreventiveHide {
  /** Who reported. */
  accountId: string;
  /** When the account first asked for the hide. */
  unlessRestoredSince: number;
}
/**
 * An intimate report leaves content on the site while an administrator's decision to keep or restore it saw all its
 * public photos. Each entry is what one decision saw; a decision without a record of it counts as having seen all.
 */
export function decidedWithoutNewPhoto(current: string[], decisions: (string[] | undefined)[]) {
  const seen = new Set(decisions.flatMap(photos => photos ?? []));
  return decisions.length > 0 && (decisions.includes(undefined) || current.every(photo => seen.has(photo)));
}
/** `moderation: null` shows the content again. */
export interface ModerationChange { moderation: ModerationHide | null; audit: ModerationAudit }
export interface ModerationStore {
  /**
   * Applies the state and its audit in one commit and resolves with the audit's history id; repeats `decide` on a concurrent write. `null` changes nothing.
   * With `movesPages`, `ads` names every ad leaving or returning with the target, and an ad published before the commit repeats `decide`.
   * A `preventive` hide is refused as `changed` under `decidedWithoutNewPhoto`, for the reports of its account that an administrator kept and the restorations at or after `unlessRestoredSince`.
   * A restoration's audit records the public photos.
   */
  change(ref: { kind: ModerationTargetKind; id: string }, movesPages: boolean, decide: (target: ModerationTarget | null, ads: string[]) => ModerationChange | null, preventive?: PreventiveHide): Promise<string | null>;
}
/** Sent after the commit; a failed notice never undoes the decision. */
export type ModerationNotice = { kind: ModerationTargetKind; id: string; title: string; /** The history entry that shows whether this notice arrived. */ auditId?: string } & (
  | { audience: "owner"; ownerId: string; event: "hidden" | "restored" | "kept" | "confirmed" | "deleted"; reason: string; rule?: ModerationRule; /** A restored ad stays off the site while its Negócio is hidden; `withheld` must not be told. */ businessHidden?: "told" | "withheld" }
  | { audience: "administrators"; event: "review_requested" }
);
export interface ModerationResult {
  kind: ModerationTargetKind;
  id: string;
  changed: boolean;
  hidden: boolean;
  profileId?: string;
  areas: ActivityArea[];
  /** Every ad whose public page a hide or restore moves, also when repeated, so a retry repairs stale caches. */
  ads: string[];
}

/** Whether the owner must not learn of this hide. An ad's hide decided while its Negócio was already hidden without notice would reveal that one; an earlier hide was already told. */
export function isHideConcealed(hide: ModerationHide, business: ModerationHide | undefined) {
  return hide.noticeWithheld === true || (business?.noticeWithheld === true && hide.hiddenAt >= business.hiddenAt);
}

/**
 * An administrator hides and restores Negócios and Anúncios; the owner may ask for a review, which never restores by
 * itself. Hiding is separate from active/paused, and a Negócio's hide reaches its ads when they are read, so restoring
 * it neither activates a paused ad nor undoes an ad's own hide.
 */
export function createModeration(dependencies: { store: ModerationStore; now(): number; /** Gates only new hides: what is already hidden can always be reviewed and restored. */ released(): Promise<boolean>; notify(notices: ModerationNotice[]): Promise<void>; /** Removes what the image CDN still serves of hidden content, then settles the `photoPurge` the hide committed. */ clearPhotos(target: { kind: ModerationTargetKind; id: string }): Promise<unknown> }) {
  const { store, now } = dependencies;
  async function run(ref: { kind: ModerationTargetKind; id: string }, decide: (target: ModerationTarget) => { change: ModerationChange; notice?: ModerationNotice } | null, movesPages = false, preventive?: PreventiveHide) {
    let outcome: { target: ModerationTarget; ads: string[]; change: ModerationChange | null; notice?: ModerationNotice | undefined } | undefined;
    const auditId = await store.change(ref, movesPages, (target, ads) => {
      if (!target) throw new ModerationError("not-found");
      const decision = decide(target);
      outcome = { target, ads, change: decision?.change ?? null, notice: decision?.notice };
      return outcome.change;
    }, preventive);
    const { target, ads, change, notice } = outcome!;
    const result: ModerationResult = {
      kind: ref.kind, id: ref.id, changed: change !== null, hidden: (change ? change.moderation : target.moderation ?? null) !== null,
      ...(target.profileId ? { profileId: target.profileId } : {}), areas: target.areas, ads,
    };
    const tell = async () => notice && await dependencies.notify([{ ...notice, ...(auditId ? { auditId } : {}) }]);
    // A slow notice must not keep hidden photos public. A repeated hide clears them again.
    await Promise.all([movesPages && result.hidden ? dependencies.clearPhotos(ref) : undefined, tell()]);
    return result;
  }
  function decision(ref: { kind: ModerationTargetKind; id: string }, subject: ModerationTarget, operation: "hide" | "restore" | "keep", actorId: string, reason: string, moderation: ModerationHide | null) {
    const { businessModeration, ownerId, title } = subject;
    const decided = (moderation ?? subject.moderation)!;
    const noticeWithheld = isHideConcealed(decided, businessModeration);
    const told = noticeWithheld ? undefined : ownerId;
    const event = { hide: "hidden", restore: "restored", keep: "kept" } as const;
    return {
      change: { moderation, audit: { operation, actorId, targetKind: ref.kind, targetId: ref.id, title, reason, ownerNotified: told !== undefined, at: now(),
        ...(operation === "hide" ? { rule: decided.rule } : {}), ...(noticeWithheld ? { noticeWithheld } : {}) } },
      ...(told
        ? { notice: { audience: "owner" as const, ownerId: told, event: event[operation], reason, title, ...ref,
            ...(moderation ? { rule: decided.rule } : businessModeration ? { businessHidden: businessModeration.noticeWithheld ? "withheld" as const : "told" as const } : {}) } }
        : {}),
    };
  }
  function administrator(actor: { uid: string; admin: boolean }) {
    if (!actor.admin) throw new ModerationError("forbidden");
    return actor.uid;
  }
  return {
    /** A `preventive` hide waits for an administrator, whose decision replaces its reason. It never undoes a decision already made about a report of its account. */
    async hide(actor: { uid: string; admin: boolean }, input: unknown, preventive?: PreventiveHide) {
      const actorId = administrator(actor);
      if (!await dependencies.released()) throw new ModerationError("unavailable");
      const { reason, rule, withholdNotice, ...ref } = moderationHideSchema.parse(input);
      return run(ref, (subject) => {
        if (subject.personal) throw new ModerationError("personal");
        // Two administrators hiding at once would otherwise replace the reason the owner already received.
        if (subject.moderation) return null;
        return decision(ref, subject, "hide", actorId, reason, { hiddenAt: now(), rule, reason, photoPurge: { startedAt: now() }, ...(withholdNotice ? { noticeWithheld: true } : {}), ...(preventive ? { preventive: true } : {}) });
      }, true, preventive);
    },
    async restore(actor: { uid: string; admin: boolean }, input: unknown) {
      const actorId = administrator(actor);
      const { reason, ...ref } = moderationDecisionSchema.parse(input);
      return run(ref, subject => subject.moderation ? decision(ref, subject, "restore", actorId, reason, null) : null, true);
    },
    /** Answers a review request without restoring; the owner may ask again later. */
    async keep(actor: { uid: string; admin: boolean }, input: unknown) {
      const actorId = administrator(actor);
      const { reason, ...ref } = moderationDecisionSchema.parse(input);
      return run(ref, (subject) => {
        if (!subject.moderation?.review) throw new ModerationError("changed");
        const { review: _answered, ...moderation } = subject.moderation;
        return decision(ref, subject, "keep", actorId, reason, moderation);
      });
    },
    async requestReview(actor: { uid: string }, input: unknown) {
      const { message, ...ref } = moderationReviewSchema.parse(input);
      return run(ref, (subject) => {
        if (subject.ownerId !== actor.uid) throw new ModerationError("not-found");
        if (!subject.moderation || isHideConcealed(subject.moderation, subject.businessModeration)) throw new ModerationError("not-hidden");
        if (subject.moderation.review) throw new ModerationError("review-pending");
        return {
          change: { moderation: { ...subject.moderation, review: { requestedAt: now(), message } },
            audit: { operation: "request_review", actorId: actor.uid, targetKind: ref.kind, targetId: ref.id, title: subject.title, reason: message, ownerNotified: false, at: now() } },
          notice: { audience: "administrators", event: "review_requested", title: subject.title, ...ref },
        };
      });
    },
  };
}

/** What the owner may read: nothing reveals a hide the law forbids telling. */
export function withoutWithheldModeration(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutWithheldModeration);
  if (typeof value !== "object" || value === null || !("moderation" in value)) return value;
  const { moderation, ...visible } = value as { moderation?: ModerationHide };
  return moderation?.noticeWithheld ? visible : value;
}
