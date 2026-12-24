import { createBusinessReferralPartners, createBusinessReferralProgress, type BusinessReferralPartnerStore, type BusinessReferralStore } from "@tudomacae/advertiser-identity/businessReferral";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import { activityAreaActive, allRecords, profileData } from "./classifiedsSupport";

function createClassifiedsBusinessReferralStore(persistence: ClassifiedsPersistence): BusinessReferralStore & BusinessReferralPartnerStore {
  return {
    async getById(id) {
      const record = await persistence.read("profile", id);
      return record ? profileData(record) : null;
    },
    async newestReferred(referrerId, limit) {
      return (await persistence.page({ kind: "profile", referredBy: referrerId, order: "createdDesc", limit })).items.map(record => profileData(record));
    },
    async referredBusinesses(referrerId) {
      return (await allRecords(persistence, { kind: "profile", referredBy: referrerId })).items.map(record => profileData(record));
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
  };
}

export function createClassifiedsBusinessReferrals(persistence: ClassifiedsPersistence) {
  const store = createClassifiedsBusinessReferralStore(persistence);
  return {
    progress: createBusinessReferralProgress({ store }),
    partners: createBusinessReferralPartners({ store, activityAreas: { isActive: value => activityAreaActive(persistence, value) } }),
  };
}
