import { afterResponse } from "./afterResponse";
import { createAdministrativeHistory, type HistoryAccount, type HistorySource } from "@tudomacae/advertiser-identity/administrativeHistory";
import { deleteAdvertiserIdentitySchema, type createAdvertiserIdentityDeletion } from "@tudomacae/advertiser-identity/identityDeletion";
import { z } from "zod";
import { createModeration, ModerationError, moderationTargetSchema, type ModerationNotice, type ModerationTargetInput } from "@tudomacae/advertiser-identity/moderation";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import type { ClassifiedsReadOperation, ClassifiedsWriteOperation } from "@tudomacae/classifieds-client/protocol";
import type { ClassifiedsActor } from "./classifiedsCapabilities";
import { recordNoticeFailures } from "./db/classifiedsAdministratorDigest";
import { createClassifiedsHistorySource, createClassifiedsModerationStore, deletionHistoryId, isNoticeWithheld, markNoticesFailed, photoPurgeStart, publicPhotoPathsOf, setPhotoPurge } from "./db/classifiedsModeration";
import { moderationMails } from "./moderationMail";
import { createNoticeDelivery, operationWarning, type NoticeDeliveryDependencies } from "./noticeDelivery";

/** What moderation needs from the accounts database: whom to write to, whom to name, and the role changes it keeps. */
export interface ModerationAccounts {
  find(ids: string[]): Promise<Map<string, HistoryAccount>>;
  roleChanges: HistorySource;
}
export type PurgeCachedPhotos = (paths: string[]) => Promise<string[]>;
type ModerationDependencies = NoticeDeliveryDependencies & {
  purgeCachedPhotos?: PurgeCachedPhotos | undefined;
  persistence: ClassifiedsPersistence; now(): number;
  administratorEmails?: (() => Promise<string[]>) | undefined; moderationReleased?: (() => Promise<boolean>) | undefined; moderationAccounts?: ModerationAccounts | undefined;
};

/** The origin already refuses the photos of hidden content; this clears what the CDN still holds. A failure is reported and kept on the hide, which already carries the pending purge. */
async function purgeHiddenPhotos(dependencies: ModerationDependencies, target: ModerationTargetInput) {
  const { persistence, now, purgeCachedPhotos = async () => [] } = dependencies;
  const warn = (event: string, causeCode: string) => operationWarning(dependencies)(event, { targetKind: target.kind, targetId: target.id, causeCode });
  const causeOf = (error: unknown) => error instanceof Error ? error.name : "unknown";
  try {
    const startedAt = await photoPurgeStart(persistence, target);
    const causes = await publicPhotoPathsOf(persistence, target).then(purgeCachedPhotos).catch((error: unknown) => [causeOf(error)]);
    if (causes.length > 0) warn("moderation_photo_purge_failed", [...new Set(causes)].sort().join(","));
    // A later hide or retry owns the pending state it recorded.
    await setPhotoPurge(persistence, target, current => current?.startedAt !== startedAt ? current : causes.length > 0 ? { startedAt: now(), failed: true } : undefined);
  }
  catch (error) {
    warn("moderation_photo_purge_unrecorded", causeOf(error));
  }
}

/** A failed notice also goes to the daily digest and is marked in the history. */
export function createModerationNotifier(dependencies: ModerationDependencies) {
  const { persistence, now } = dependencies;
  return createNoticeDelivery<ModerationNotice>(dependencies, {
    event: "moderation_notice",
    mails: moderationMails,
    recipients(notices) {
      const owners = [...new Set(notices.flatMap(notice => notice.audience === "administrators" ? [] : [notice.ownerId]))];
      const administrators = notices.some(({ audience }) => audience === "administrators") ? dependencies.administratorEmails?.() : undefined;
      const found = owners.length > 0 ? dependencies.moderationAccounts?.find(owners) : undefined;
      return async (notice) => {
        if (notice.audience === "administrators") return await administrators ?? [];
        const email = (await found)?.get(notice.ownerId)?.email;
        if (!email) throw Object.assign(new Error("Owner has no reachable address"), { name: "OwnerUnreachable" });
        return [email];
      };
    },
    async record(notices) {
      const at = now();
      await recordNoticeFailures(persistence, notices.map(({ kind, title, audience }) => ({ moderated: { kind, title }, audience, at })), () => crypto.randomUUID());
      await markNoticesFailed(persistence, notices.flatMap(({ auditId }) => auditId ? [auditId] : []));
    },
  });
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
  const moderation = createModeration({ store: createClassifiedsModerationStore(persistence), now, notify, clearPhotos: target => afterResponse(dependencies.waitUntil, purgeHiddenPhotos(dependencies, target)), released: async () => await dependencies.moderationReleased?.() === true });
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
          const target = moderationTargetSchema.parse(input);
          if (!await setPhotoPurge(persistence, target, () => ({ startedAt: now() }))) throw new ModerationError("not-hidden");
          await afterResponse(dependencies.waitUntil, purgeHiddenPhotos(dependencies, target));
          return null;
        }
        case "moderation.requestReview": return moderation.requestReview(actor, input);
      }
    },
  };
}
