import type { BusinessReferralStore } from "@tudomacae/advertiser-identity/businessReferral";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import { allRecords, profileData } from "./classifiedsSupport";

export function createClassifiedsBusinessReferralStore(persistence: ClassifiedsPersistence): BusinessReferralStore {
  return {
    async referredBusinesses(referrerId) {
      return (await allRecords(persistence, { kind: "profile", referredBy: referrerId })).items.map(record => profileData(record));
    },
    async hasPublishedAd(profileId) {
      const ads = await allRecords(persistence, { kind: "ad", profileId, status: "active", completedPublication: true });
      return ads.items.some(record => record.body.deleting !== true);
    },
    async referredWithPublishedAd(referrerId) {
      const ads = await allRecords(persistence, { kind: "ad", referredProfilesOf: referrerId, status: "active", completedPublication: true });
      // Same precedence as the generated profile_id column that referredProfilesOf matches.
      return new Set(ads.items.filter(record => record.body.deleting !== true).map(record => String(record.body.advertiserProfileId ?? record.body.profileId)));
    },
  };
}
