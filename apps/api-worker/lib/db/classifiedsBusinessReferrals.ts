import { createBusinessReferralPartners, createBusinessReferralProgress, type BusinessReferralPartnerStore, type BusinessReferralStore } from "@tudomacae/advertiser-identity/businessReferral";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import { activityAreaActive, allRecords, profileData } from "./classifiedsSupport";

function createClassifiedsBusinessReferralStore(persistence: ClassifiedsPersistence, database: D1Database | undefined): BusinessReferralStore & BusinessReferralPartnerStore {
  const points = () => {
    if (!database) throw new Error("Referral points need the Classifieds database.");
    return database;
  };
  return {
    async getById(id) {
      const record = await persistence.read("profile", id);
      return record ? profileData(record) : null;
    },
    async newestReferred(referrerId, limit) {
      return (await persistence.page({ kind: "profile", referredBy: referrerId, order: "createdDesc", limit })).items.map(record => profileData(record));
    },
    async referredBusinesses(referrerId) {
      return (await allRecords(persistence, { kind: "profile", referredBy: referrerId })).items.map(record => ({ profile: profileData(record), version: record.version }));
    },
    async referredBusiness(id) {
      const record = await persistence.read("profile", id);
      return record ? { profile: profileData(record), version: record.version } : null;
    },
    async hasPublishedAd(profileId) {
      // The owner reads this answer, so it counts hidden ads: a step going back to pending would reveal a hide the law forbids telling.
      const ads = await allRecords(persistence, { kind: "ad", profileId, status: "active", completedPublication: true });
      return ads.items.some(record => record.body.deleting !== true);
    },
    async referredWithPublishedAd(referrerId) {
      const ads = await allRecords(persistence, { kind: "ad", referredProfilesOf: referrerId, status: "active", completedPublication: true, publiclyVisible: true });
      // Same precedence as the generated profile_id column that referredProfilesOf matches.
      return new Set(ads.items.filter(record => record.body.deleting !== true).map(record => String(record.body.advertiserProfileId ?? record.body.profileId)));
    },
    async credit({ referrerId, referred, creditedAt }) {
      // The join keeps only Profiles still at the version that was assessed. `WHERE true` lets SQLite parse the upsert after a SELECT.
      const insert = points().prepare(`INSERT INTO classifieds_referral_credits (referrer_id, referred_id, credited_at)
        SELECT ?1, records.id, ?3 FROM json_each(?2) assessed
        JOIN classifieds_records records ON records.kind = 'profile' AND records.namespace = '' AND records.id = assessed.value ->> 'id' AND records.version = assessed.value ->> 'version'
        WHERE true ON CONFLICT (referrer_id, referred_id) DO NOTHING`).bind(referrerId, JSON.stringify(referred), creditedAt);
      const count = points().prepare("SELECT count(*) AS credited FROM classifieds_referral_credits WHERE referrer_id = ?").bind(referrerId);
      const results = await points().batch([insert, count]);
      return Number((results.at(-1)!.results[0] as { credited: number }).credited);
    },
    async spentPoints(businessId) {
      const row = await points().prepare("SELECT coalesce(sum(points), 0) AS spent FROM classifieds_point_spends WHERE business_id = ?").bind(businessId).first<{ spent: number }>();
      return Number(row?.spent ?? 0);
    },
  };
}

export function createClassifiedsBusinessReferrals(persistence: ClassifiedsPersistence, database: D1Database | undefined, now: () => number) {
  const store = createClassifiedsBusinessReferralStore(persistence, database);
  return {
    progress: createBusinessReferralProgress({ store, now }),
    partners: createBusinessReferralPartners({ store, activityAreas: { isActive: value => activityAreaActive(persistence, value) } }),
  };
}
