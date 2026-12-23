import { createAdministrativeHistory, type HistoryAccount, type HistorySource } from "@tudomacae/advertiser-identity/administrativeHistory";
import { deleteAdvertiserIdentitySchema, type createAdvertiserIdentityDeletion } from "@tudomacae/advertiser-identity/identityDeletion";
import { z } from "zod";
import { createModeration, ModerationError, moderationTargetSchema, type ModerationNotice, type ModerationTargetInput } from "@tudomacae/advertiser-identity/moderation";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import type { ClassifiedsReadOperation, ClassifiedsWriteOperation } from "@tudomacae/classifieds-client/protocol";
import type { BusinessClaimMail } from "./businessClaimMail";
import type { ClassifiedsActor } from "./classifiedsCapabilities";
import { recordNoticeFailures } from "./db/classifiedsAdministratorDigest";
import { createClassifiedsHistorySource, createClassifiedsModerationStore, deletionHistoryId, isNoticeWithheld, markNoticesFailed, markPhotosCached, publicPhotosOf } from "./db/classifiedsModeration";
import { isSyntheticJourneyEmail } from "./humanChallenge";
import { moderationMails } from "./moderationMail";
import { noticeCause } from "./noticeCause";

/** What moderation needs from the accounts database: whom to write to, whom to name, and the role changes it keeps. */
export interface ModerationAccounts {
  find(ids: string[]): Promise<Map<string, HistoryAccount>>;
  roleChanges: HistorySource;
}
export type PurgeCachedPhotos = (photos: { ownerKind: "ad" | "profile"; path: string }[]) => Promise<string[]>;
type ModerationDependencies = {
  purgeCachedPhotos?: PurgeCachedPhotos | undefined;
  persistence: ClassifiedsPersistence; now(): number; correlationId: string; environment?: string | undefined; release?: string | undefined;
  sendMail?: ((mail: BusinessClaimMail) => Promise<void>) | undefined; publicOrigin?: string | undefined;
  administratorEmails?: (() => Promise<string[]>) | undefined; moderationReleased?: (() => Promise<boolean>) | undefined; moderationAccounts?: ModerationAccounts | undefined;
};

const moderationWarning = (dependencies: ModerationDependencies) => (event: string, details: Record<string, unknown>) => console.warn(JSON.stringify({ severity: "WARNING", event, service: "api-worker", environment: dependencies.environment ?? "unknown", release: dependencies.release ?? "unknown", correlationId: dependencies.correlationId, outcome: "failed", ...details }));

/** The hide already committed and the origin already refuses its photos; what the CDN still holds is cleared here. Resolves with whether nothing stayed cached; a failure is reported and kept on the hide. */
async function clearCachedPhotos(dependencies: ModerationDependencies, target: ModerationTargetInput) {
  const { persistence, purgeCachedPhotos } = dependencies;
  if (!purgeCachedPhotos) return true;
  const report = (causeCode: string) => moderationWarning(dependencies)("moderation_photo_purge_failed", { targetKind: target.kind, targetId: target.id, causeCode });
  try {
    const causes = await purgeCachedPhotos(await publicPhotosOf(persistence, target))
      .catch((error: unknown) => [error instanceof Error ? error.name : "unknown"]);
    if (causes.length > 0) report([...new Set(causes)].sort().join(","));
    await markPhotosCached(persistence, target, causes.length > 0);
    return causes.length === 0;
  }
  catch (error) {
    report(error instanceof Error ? error.name : "unknown");
    return false;
  }
}

/** The decision already committed; a failed notice is reported, kept for the daily digest and marked in the history, never retried by repeating the decision. */
export function createModerationNotifier(dependencies: ModerationDependencies) {
  const administratorEmails = async () => await dependencies.administratorEmails?.() ?? [];
  async function recipients(notice: ModerationNotice) {
    if (notice.audience === "administrators") return await administratorEmails();
    const owner = (await dependencies.moderationAccounts?.find([notice.ownerId]))?.get(notice.ownerId);
    if (!owner?.email) throw Object.assign(new Error("Owner has no reachable address"), { name: "OwnerUnreachable" });
    return [owner.email];
  }
  const warn = moderationWarning(dependencies);
  async function record(notices: ModerationNotice[]) {
    const at = dependencies.now();
    try {
      await recordNoticeFailures(dependencies.persistence, notices.map(({ kind, title, audience }) => ({ moderated: { kind, title }, audience, at })), () => crypto.randomUUID());
      await markNoticesFailed(dependencies.persistence, notices.flatMap(({ auditId }) => auditId ? [auditId] : []));
    }
    catch (error) {
      warn("moderation_notice_failure_unrecorded", { causeCode: error instanceof Error ? error.name : "unknown" });
    }
  }
  /** Resolves with what went wrong, one error per undelivered message. */
  async function deliver(notice: ModerationNotice, sendMail: (mail: BusinessClaimMail) => Promise<void>, publicOrigin: string): Promise<unknown[]> {
    try {
      const mails = moderationMails(notice, publicOrigin, (await recipients(notice)).filter(email => !isSyntheticJourneyEmail(email)));
      return (await Promise.allSettled(mails.map(sendMail))).flatMap(result => result.status === "rejected" ? [result.reason as unknown] : []);
    }
    catch (error) {
      return [error];
    }
  }
  return async (notices: ModerationNotice[]) => {
    const { sendMail, publicOrigin } = dependencies;
    if (!sendMail || !publicOrigin) return;
    const failures = await Promise.all(notices.map(notice => deliver(notice, sendMail, publicOrigin)));
    const errors = failures.flat();
    if (errors.length === 0) return;
    warn("moderation_notice_failed", { count: errors.length, causeCode: noticeCause(errors) });
    await record(notices.filter((_, index) => failures[index]!.length > 0));
  };
}

const { id, reason, confirmedTitle, idempotencyKey } = deleteAdvertiserIdentitySchema.shape;
const deletionNoticeSchema = z.object({ id, reason, confirmedTitle, idempotencyKey });

async function noticeableOwner(persistence: ClassifiedsPersistence, profileId: string) {
  const profile = (await persistence.read("profile", profileId))?.body;
  return isNoticeWithheld(profile?.moderation) ? undefined : profile?.userId;
}

/** Deletes the identity and, when someone else owned it, tells that owner why. */
export async function notifyingIdentityDeletion(dependencies: {
  persistence: ClassifiedsPersistence; moderationReleased?: (() => Promise<boolean>) | undefined; notify: ReturnType<typeof createModerationNotifier>;
  remove: ReturnType<typeof createAdvertiserIdentityDeletion>["delete"];
}, input: Record<string, unknown> & { actorId: string }) {
  const request = deletionNoticeSchema.safeParse(input).data;
  // The owner is only readable before the deletion.
  const ownerId = request && await dependencies.moderationReleased?.() ? await noticeableOwner(dependencies.persistence, request.id) : undefined;
  const result = await dependencies.remove(input);
  if (request && typeof ownerId === "string" && ownerId !== input.actorId && !result.replayed)
    await dependencies.notify([{ audience: "owner", event: "deleted", kind: "business", id: result.profileId, ownerId, title: request.confirmedTitle, reason: request.reason, auditId: deletionHistoryId(input.actorId, request.idempotencyKey) }]);
  return result;
}

const noRoleChanges: HistorySource = { read: async () => ({ items: [], more: false }) };

export function createClassifiedsModeration(dependencies: ModerationDependencies & { notify: ReturnType<typeof createModerationNotifier> }) {
  const { persistence, now, notify, moderationAccounts } = dependencies;
  const moderation = createModeration({ store: createClassifiedsModerationStore(persistence), now, notify, clearPhotos: target => clearCachedPhotos(dependencies, target), released: async () => await dependencies.moderationReleased?.() === true });
  const history = createAdministrativeHistory({
    sources: { classifieds: createClassifiedsHistorySource(persistence), roles: moderationAccounts?.roleChanges ?? noRoleChanges },
    accounts: async ids => moderationAccounts?.find(ids) ?? new Map<string, HistoryAccount>(),
  });
  return {
    hide: moderation.hide,
    /** The caller has already required an administrator. */
    async read(operation: ClassifiedsReadOperation, input: unknown) {
      if (operation === "moderation.history") return history.read(input);
    },
    async write(operation: ClassifiedsWriteOperation, input: unknown, actor: ClassifiedsActor) {
      switch (operation) {
        case "moderation.hide": return moderation.hide(actor, input);
        case "moderation.restore": return moderation.restore(actor, input);
        case "moderation.keep": return moderation.keep(actor, input);
        case "moderation.clearPhotos": {
          if (!actor.admin) throw new ModerationError("forbidden");
          return { cleared: await clearCachedPhotos(dependencies, moderationTargetSchema.parse(input)) };
        }
        case "moderation.requestReview": return moderation.requestReview(actor, input);
      }
    },
  };
}
