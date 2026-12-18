import type { AdvertiserProfileData } from "../model";
import { AdvertiserProfileAccessError } from "./advertiserProfileRules";
import { toBusiness, type ActiveActivityAreas, type BusinessPublicData } from "./businessCatalogRules";
import { memoizedActivityAreas } from "./businessCatalogRotation";

/** The newest favorites an account sees; older ones stay stored. */
const listLimit = 100;

export interface BusinessFavorite {
  userId: string;
  businessId: string;
}

export interface BusinessFavoriteStore {
  getBusiness(id: string): Promise<AdvertiserProfileData | null>;
  /** Keeps the first `createdAt` when the account already favorited this Business, and stores nothing once the Business is gone. */
  add(favorite: BusinessFavorite & { createdAt: number }): Promise<void>;
  remove(favorite: BusinessFavorite): Promise<void>;
  has(favorite: BusinessFavorite): Promise<boolean>;
  /** The favorited Businesses still stored, newest favorite first, in one read. */
  newest(userId: string, limit: number): Promise<AdvertiserProfileData[]>;
}

/** An account favorites only Businesses the public catalog shows, and its list shows only those it still shows. */
export function createBusinessFavorites(dependencies: { store: BusinessFavoriteStore; activityAreas: ActiveActivityAreas; now(): number }) {
  const { store } = dependencies;
  return {
    async favorite(input: BusinessFavorite) {
      const profile = await store.getBusiness(input.businessId);
      if (!profile || !await toBusiness(profile, dependencies.activityAreas)) throw new AdvertiserProfileAccessError("not-found");
      await store.add({ ...input, createdAt: dependencies.now() });
      return { favorited: true };
    },
    async unfavorite(input: BusinessFavorite) {
      await store.remove(input);
      return { favorited: false };
    },
    async isFavorite(input: BusinessFavorite) {
      return { favorited: await store.has(input) };
    },
    async listMine(input: { userId: string }): Promise<BusinessPublicData[]> {
      const activityAreas = memoizedActivityAreas(dependencies.activityAreas);
      const businesses = await Promise.all((await store.newest(input.userId, listLimit)).map(profile => toBusiness(profile, activityAreas)));
      return businesses.filter(business => business !== null);
    },
  };
}
