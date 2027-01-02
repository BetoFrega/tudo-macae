import { hasCompletedPublication, visibleAdImages } from "@tudomacae/ads/visibility";
import type { BusinessOfferNoticeStore, OfferNoticeSpend } from "@tudomacae/advertiser-identity/businessOfferNotice";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import { data } from "./classifiedsAdsRecords";
import { profileData } from "./classifiedsSupport";

type SpendRow = { id: string; business_id: string; ad_id: string; points: number; recipients: number; spent_at: number; delivered_at: number | null };
export type ContactableAccounts = (ids: readonly string[]) => Promise<Map<string, { email: string; emailVerified: boolean }>>;

const spend = (row: SpendRow): OfferNoticeSpend => ({
  id: row.id, businessId: row.business_id, adId: row.ad_id, points: row.points, recipients: row.recipients, spentAt: row.spent_at,
  ...(row.delivered_at === null ? {} : { deliveredAt: row.delivered_at }),
});

/** The public listing's conditions, apart from moderation, which the notice refuses without saying why. */
const published = (ad: ReturnType<typeof data>) => ad.status === "active" && hasCompletedPublication(ad) && ad.deleting !== true;

export function createClassifiedsOfferNoticeStore(dependencies: { persistence: ClassifiedsPersistence; database: D1Database; accounts: ContactableAccounts }): BusinessOfferNoticeStore {
  const { database, persistence } = dependencies;
  return {
    async ad(id) {
      const record = await persistence.read("ad", id);
      if (!record) return null;
      const ad = data(record);
      const business = ad.advertiserProfileId ? await persistence.read("profile", ad.advertiserProfileId) : null;
      const photo = visibleAdImages(ad.images, ad.withheldPhotos).sort((left, right) => left.order - right.order)[0];
      return {
        id: ad.id, title: ad.title, slug: ad.slug, businessId: ad.advertiserProfileId ?? "",
        published: published(ad), hidden: ad.moderation !== undefined || business?.body.moderation !== undefined,
        publishedAt: typeof ad.publishedAt === "number" ? ad.publishedAt : ad.createdAt,
        photoPath: photo?.path,
      };
    },
    async business(id) {
      const record = await persistence.read("profile", id);
      return record ? profileData(record) : null;
    },
    // Random order, so a Business above the recipient limit reaches different people each week instead of the same first ones.
    async favoriters(businessId) {
      const { results } = await database.prepare(`SELECT favorites.user_id, consents.granted, consents.unsubscribe_token FROM classifieds_favorites favorites
        LEFT JOIN classifieds_offers_consents consents ON consents.user_id = favorites.user_id WHERE favorites.profile_id = ? ORDER BY random()`)
        .bind(businessId).all<{ user_id: string; granted: number | null; unsubscribe_token: string | null }>();
      // Addresses are read only for accounts that agreed to offers; the others' stay in the account database.
      const agreed = results.filter(row => row.granted === 1);
      const accounts = agreed.length ? await dependencies.accounts(agreed.map(row => row.user_id)) : new Map();
      return results.map((row) => {
        const account = accounts.get(row.user_id);
        return {
          userId: row.user_id, email: account?.email, emailVerified: account?.emailVerified === true,
          ...(row.granted === null ? {} : { consent: { granted: row.granted === 1, unsubscribeToken: row.unsubscribe_token! } }),
        };
      });
    },
    async confirmedAddress(userId) {
      const account = (await dependencies.accounts([userId])).get(userId);
      return account?.emailVerified ? account.email : undefined;
    },
    async lastSpentAt(businessId) {
      const row = await database.prepare("SELECT max(spent_at) AS spent_at FROM classifieds_point_spends WHERE business_id = ? AND released_at IS NULL").bind(businessId).first<{ spent_at: number | null }>();
      return row?.spent_at ?? undefined;
    },
    async announced(adId) {
      return await database.prepare("SELECT 1 FROM classifieds_point_spends WHERE ad_id = ? LIMIT 1").bind(adId).first() !== null;
    },
    async findSpend(id) {
      const row = await database.prepare("SELECT id, business_id, ad_id, points, recipients, spent_at, delivered_at FROM classifieds_point_spends WHERE id = ? AND released_at IS NULL").bind(id).first<SpendRow>();
      return row && spend(row);
    },
    async spend(value, guard) {
      // One statement: two presses that race cannot both pass the balance, weekly and once-per-Ad checks.
      const result = await database.prepare(`INSERT INTO classifieds_point_spends (id, business_id, ad_id, points, recipients, spent_at)
        SELECT ?1, ?2, ?3, ?4, ?5, ?6
        WHERE ?7 - (SELECT coalesce(sum(points), 0) FROM classifieds_point_spends WHERE business_id = ?2 AND released_at IS NULL) >= ?4
          AND NOT EXISTS (SELECT 1 FROM classifieds_point_spends WHERE business_id = ?2 AND released_at IS NULL AND spent_at > ?8)
          AND NOT EXISTS (SELECT 1 FROM classifieds_point_spends WHERE ad_id = ?3)
        ON CONFLICT (id) DO NOTHING`)
        .bind(value.id, value.businessId, value.adId, value.points, value.recipients, value.spentAt, guard.earned, guard.notBefore).run();
      return result.meta.changes === 1;
    },
    async refund(id) {
      await database.prepare("DELETE FROM classifieds_point_spends WHERE id = ?").bind(id).run();
    },
    async finish(id, delivery) {
      await database.prepare("UPDATE classifieds_point_spends SET recipients = ?, delivered_at = ? WHERE id = ? AND released_at IS NULL").bind(delivery.recipients, delivery.deliveredAt, id).run();
    },
    async releaseUnfinished(businessId, staleBefore) {
      // The row stays as the mark that its Ad was announced; `released_at` takes it out of every sum and of the week.
      const { results } = await database.prepare("UPDATE classifieds_point_spends SET released_at = ?2 WHERE business_id = ?1 AND released_at IS NULL AND delivered_at IS NULL AND spent_at <= ?2 RETURNING id").bind(businessId, staleBefore).all();
      return results.length;
    },
  };
}
