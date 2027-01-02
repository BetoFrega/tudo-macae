import type { AdManagementStore, AdRemoval } from "@tudomacae/ads/management";
import { isHideConcealed } from "@tudomacae/advertiser-identity/moderation";
import { AdOperationError } from "@tudomacae/ads/operationError";
import { hasCompletedPublication, visibleAdImages } from "@tudomacae/ads/visibility";
import { PersistenceConflict, type Transaction } from "@tudomacae/classifieds-persistence";
import { isNoticeWithheld, recordModerationAudit, storedModeration } from "./classifiedsModeration";
import { jsonValue } from "./classifiedsSupport";
import { body, data, forbidden, publicAd } from "./classifiedsAdsRecords";
import type { ClassifiedsAdContext } from "./classifiedsAdsContext";

/** Whom a deletion would tell. A notice about an ad would also reveal its Negócio's hide, which the law may forbid telling, unless the owner already knew of the ad's own hide. */
async function noticeTarget(tx: Transaction, ad: ReturnType<typeof data>) {
  const profile = ad.advertiserProfileId ? (await tx.read("profile", ad.advertiserProfileId))?.body : { userId: ad.userId };
  const business = storedModeration(profile?.moderation);
  return { accountId: profile?.userId, withheld: ad.moderation ? isHideConcealed(ad.moderation, business) : isNoticeWithheld(business) };
}
const reasonReader = (withheld: boolean) => withheld ? "O dono não será avisado. O motivo fica só no histórico." : "O dono recebe este texto por e-mail. Não cite quem denunciou.";

export function createManagementStore(context: ClassifiedsAdContext): AdManagementStore {
  const { persistence, actorId, now, authority, authorize, readAll, cleanup, urls, readAd, listAds } = context;
  /** Null for the owner; anyone else must say why, and the record commits with the deletion. */
  async function removalByOther(tx: Transaction, id: string, value: ReturnType<typeof data>, reason: string | undefined): Promise<AdRemoval | null> {
    const { accountId, withheld } = await noticeTarget(tx, value);
    if (accountId === actorId) return null;
    if (!reason) throw new AdOperationError("reason-required", `Este anúncio é de outra conta. Informe a regra dos Termos que ele violou e o motivo. ${reasonReader(withheld)}`);
    const ownerId = typeof accountId === "string" && !withheld ? accountId : undefined;
    const auditId = await recordModerationAudit(tx, { operation: "delete", actorId, targetKind: "ad", targetId: id, title: value.title, reason, ownerNotified: ownerId !== undefined, ...(withheld ? { noticeWithheld: true } : {}), at: now() });
    return { title: value.title, reason, auditId, ...(ownerId ? { ownerId } : {}) };
  }
  return {
    async create(record) {
      const id = context.newId();
      const committed = await persistence.transact({ actorId, key: id, operation: "ads.create", input: jsonValue(record) }, async (tx) => {
        const [existing, deletion, profile] = await Promise.all([
          tx.read("ad", id), tx.read("retirement", id, "ad_deletions"), tx.read("profile", record.advertiserProfileId),
        ]);
        if (existing || deletion) throw new PersistenceConflict();
        authority.create(profile?.body ?? null);
        tx.put({ kind: "ad", id, body: body({ ...record, userId: actorId, createdAt: now(), revision: 1 }) });
        return null;
      });
      if (committed.replayed) {
        const current = await persistence.read("ad", id);
        if (!current) forbidden();
        await authorize(current, persistence, false);
      }
      return id;
    },
    getById: readAd,
    getAll: () => {
      authority.administrator();
      return listAds({ kind: "ad", order: "createdDesc" });
    },
    async getByUserId(userId) {
      authority.owner(userId);
      const ads = await listAds({ kind: "ad", advertiserOwnerId: userId, order: "createdDesc" });
      return ads.filter(ad => ad.trashRestoreStatus === undefined);
    },
    async getActiveByProfileId(profileId) {
      const [profile, records] = await Promise.all([
        persistence.read("profile", profileId),
        readAll({ kind: "ad", profileId, order: "createdDesc" }),
      ]);
      if (!authority.canListForProfile(profile?.body ?? null)) return [];
      const ads = records.items.map(data)
        .filter(ad => hasCompletedPublication(ad) && ad.status === "active" && !ad.deleting && !ad.moderation)
        .map(ad => publicAd(ad, visibleAdImages(ad.images, ad.withheldPhotos)));
      return Promise.all(ads.map(async ad => ({ ...ad, images: await urls(ad.id, ad.images) })));
    },
    async delete(id, reason) {
      let removal: AdRemoval | null = null;
      const noticesReleased = await context.moderationReleased?.() === true;
      await persistence.transact(null, async (tx) => {
        // A retried transaction may find the ad already gone, and must not repeat the notice of the lost attempt.
        removal = null;
        const record = await tx.read("ad", id);
        if (record) {
          const value = await authorize(record, tx);
          authority.completed(value);
          authority.untrashed(value);
          removal = noticesReleased ? await removalByOther(tx, id, value, reason) : null;
          await cleanup(tx, id, [...value.images.map(image => image.path), ...value.pendingImageCleanupPaths ?? [], ...value.pendingImageCleanupClaims ?? [], ...(value.pendingImageUploadReservations ?? []).map(item => item.path)]);
          await tx.read("retirement", id, "ad_deletions");
          tx.put({ kind: "retirement", id, namespace: "ad_deletions", body: { userId: actorId, deletedAt: now() } });
          tx.remove("ad", id);
        }
        return null;
      });
      return removal;
    },
  };
}
