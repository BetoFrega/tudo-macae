import type { AdManagementStore } from "@tudomacae/ads/management";
import { hasCompletedPublication, visibleAdImages } from "@tudomacae/ads/visibility";
import { PersistenceConflict } from "@tudomacae/classifieds-persistence";
import { jsonValue } from "./classifiedsSupport";
import { body, data, forbidden, publicAd } from "./classifiedsAdsRecords";
import type { ClassifiedsAdContext } from "./classifiedsAdsContext";

export function createManagementStore(context: ClassifiedsAdContext): AdManagementStore {
  const { persistence, actorId, now, authority, authorize, readAll, cleanup, urls, readAd, listAds } = context;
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
        .filter(ad => hasCompletedPublication(ad) && ad.status === "active" && !ad.deleting)
        .map(ad => publicAd(ad, visibleAdImages(ad.images)));
      return Promise.all(ads.map(async ad => ({ ...ad, images: await urls(ad.id, ad.images) })));
    },
    async delete(id) {
      await persistence.transact(null, async (tx) => {
        const record = await tx.read("ad", id);
        if (record) {
          const value = await authorize(record, tx);
          authority.completed(value);
          authority.untrashed(value);
          await cleanup(tx, id, [...value.images.map(image => image.path), ...value.pendingImageCleanupPaths ?? [], ...value.pendingImageCleanupClaims ?? [], ...(value.pendingImageUploadReservations ?? []).map(item => item.path)]);
          await tx.read("retirement", id, "ad_deletions");
          tx.put({ kind: "retirement", id, namespace: "ad_deletions", body: { userId: actorId, deletedAt: now() } });
          tx.remove("ad", id);
        }
        return null;
      });
    },
  };
}
