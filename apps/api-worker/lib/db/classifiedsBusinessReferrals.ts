import { createBusinessReferralPartners, createBusinessReferralProgress, type BusinessReferralPartnerStore, type BusinessReferralStore } from "@tudomacae/advertiser-identity/businessReferral";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import { activityAreaActive, allRecords, profileData } from "./classifiedsSupport";

type Total = { id: string; total: number };
const totals = (rows: Total[]) => new Map(rows.map(row => [row.id, Number(row.total)]));

function createClassifiedsBusinessReferralStore(persistence: ClassifiedsPersistence, database: D1Database | undefined): BusinessReferralStore & BusinessReferralPartnerStore {
  const points = () => {
    if (!database) throw new Error("Referral points need the Classifieds database.");
    return database;
  };
  async function withAd(profileIds: string[], visibility: { publiclyVisible?: true }) {
    const ads = await allRecords(persistence, { kind: "ad", profileIds, status: "active", completedPublication: true, ...visibility });
    // Same precedence as the generated profile_id column that profileIds matches.
    return new Set(ads.items.filter(record => record.body.deleting !== true).map(record => String(record.body.advertiserProfileId ?? record.body.profileId)));
  }
  return {
    async getById(id) {
      const record = await persistence.read("profile", id);
      return record ? profileData(record) : null;
    },
    async newestReferred(referrerId, limit) {
      return (await persistence.page({ kind: "profile", referredBy: referrerId, order: "createdDesc", limit })).items.map(record => profileData(record));
    },
    async referredBusinesses(referrerIds) {
      return (await allRecords(persistence, { kind: "profile", referredByAny: referrerIds })).items.map(record => ({ profile: profileData(record), version: record.version }));
    },
    async referredBusiness(id) {
      const record = await persistence.read("profile", id);
      return record ? { profile: profileData(record), version: record.version } : null;
    },
    // The owner reads this answer, so it counts hidden ads: a step going back to pending would reveal a hide the law forbids telling.
    withPublishedAd: profileIds => withAd(profileIds, {}),
    withPublicAd: profileIds => withAd(profileIds, { publiclyVisible: true }),
    async credit({ referrerIds, referred, creditedAt }) {
      // The join keeps only Profiles still at the version that was assessed. `WHERE true` lets SQLite parse the upsert after a SELECT.
      const insert = points().prepare(`INSERT INTO classifieds_referral_credits (referrer_id, referred_id, credited_at)
        SELECT assessed.value ->> 'referrerId', records.id, ?2 FROM json_each(?1) assessed
        JOIN classifieds_records records ON records.kind = 'profile' AND records.namespace = '' AND records.id = assessed.value ->> 'id' AND records.version = assessed.value ->> 'version'
        WHERE true ON CONFLICT (referrer_id, referred_id) DO NOTHING`).bind(JSON.stringify(referred), creditedAt);
      const count = points().prepare("SELECT referrer_id AS id, count(*) AS total FROM classifieds_referral_credits WHERE referrer_id IN (SELECT value FROM json_each(?)) GROUP BY referrer_id").bind(JSON.stringify(referrerIds));
      const results = await points().batch([insert, count]);
      return totals(results.at(-1)!.results as Total[]);
    },
    async spentPoints(businessIds) {
      const rows = await points().prepare("SELECT business_id AS id, sum(points) AS total FROM classifieds_point_spends WHERE released_at IS NULL AND business_id IN (SELECT value FROM json_each(?)) GROUP BY business_id").bind(JSON.stringify(businessIds)).all<Total>();
      return totals(rows.results);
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
