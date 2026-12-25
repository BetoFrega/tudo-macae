import type { AdvertiserProfileData } from "../model";
import { toBusiness, type ActiveActivityAreas, type BusinessPublicData } from "./businessCatalogRules";
import { memoizedActivityAreas } from "./businessCatalogRotation";

const pointsPerReferral = 10;
const referrerIdPattern = /^[\w-]{1,128}$/u;

/** A Business id as it may arrive from a link or cookie; any other value carries no referral. */
export function referrerIdFrom(value: unknown): string | undefined {
  return typeof value === "string" && referrerIdPattern.test(value) ? value : undefined;
}

export type IgnoredReferralReason = "malformed" | "not-found" | "not-public" | "own-business";

type ReferrerCatalog = { getById(id: string): Promise<AdvertiserProfileData | null>; activityAreas: ActiveActivityAreas };

async function referralRejection(
  referrerId: string | undefined,
  userId: string,
  catalog: ReferrerCatalog,
): Promise<IgnoredReferralReason | null> {
  if (!referrerId) return "malformed";
  const referrer = await catalog.getById(referrerId);
  if (!referrer) return "not-found";
  if (referrer.userId === userId) return "own-business";
  return await toBusiness(referrer, catalog.activityAreas) ? null : "not-public";
}

/** Only an existing public Business that the creating account does not own can refer it; any other referral is reported and dropped. */
export async function acceptedReferrer(
  value: unknown,
  userId: string,
  catalog: ReferrerCatalog,
  reportIgnored?: (input: { reason: IgnoredReferralReason }) => void,
): Promise<string | undefined> {
  if (value === undefined) return undefined;
  const referrerId = referrerIdFrom(value);
  const rejection = await referralRejection(referrerId, userId, catalog);
  if (rejection) reportIgnored?.({ reason: rejection });
  return rejection ? undefined : referrerId;
}

function hasWhatsappContact(profile: AdvertiserProfileData) {
  return profile.contacts?.some(contact => contact.isWhatsapp) ?? false;
}

/** A referred Profile with the version of the record it was read from. */
export interface ReferredBusiness { profile: AdvertiserProfileData; version: string }

export interface BusinessReferralStore {
  /** Profiles whose `referredBy` names this Business. */
  referredBusinesses(referrerId: string): Promise<ReferredBusiness[]>;
  /** The Profile as stored now, or null once it is gone. */
  referredBusiness(id: string): Promise<ReferredBusiness | null>;
  /** Whether the Profile has at least one published, active Ad. */
  hasPublishedAd(profileId: string): Promise<boolean>;
  /** Ids of this Business's referred profiles that have a published, active Ad, read in one batch whatever the referral count. */
  referredWithPublishedAd(referrerId: string): Promise<ReadonlySet<string>>;
  /**
   * Records each referral not yet credited whose Profile still has the given version, and keeps the
   * first `creditedAt` of the others; then counts this Business's credited referrals.
   */
  credit(input: { referrerId: string; referred: Array<{ id: string; version: string }>; creditedAt: number }): Promise<number>;
  /** Points this Business spent in the points store, summed over every spend still recorded. */
  spentPoints(businessId: string): Promise<number>;
}

export interface BusinessReferralProgress {
  businessId: string;
  hasWhatsapp: boolean;
  hasPublishedAd: boolean;
  /**
   * Referred Businesses that were once seen with a WhatsApp contact and a published, active Ad.
   * The API answers before the web deploys, and the web in production reads this name: renaming it
   * needs both names served for one release.
   */
  validReferrals: number;
  /** Earned points: 10 per credited referral, plus 10 when this Business arrived through a referral. Levels compare against these; spending never lowers them. */
  points: number;
  /** Earned points minus the points spent in the points store; never negative. */
  balance: number;
}

export function createBusinessReferralProgress(dependencies: { store: BusinessReferralStore; now(): number }) {
  const { store } = dependencies;
  /**
   * A credit is permanent, so WhatsApp and the Ad must hold at the same moment. The Ads are read after
   * the Profiles, and credit() skips a Profile whose version changed since: an unchanged Profile had
   * its WhatsApp when the Ads were read. Reading the two in parallel, or crediting without the version,
   * could credit a referral that was never valid.
   */
  async function validNow(referrerId: string, referred: ReferredBusiness[]) {
    const withWhatsapp = referred.filter(({ profile }) => hasWhatsappContact(profile));
    if (!withWhatsapp.length) return [];
    const withPublishedAd = await store.referredWithPublishedAd(referrerId);
    return withWhatsapp.filter(({ profile }) => withPublishedAd.has(profile.id)).map(({ profile, version }) => ({ id: profile.id, version }));
  }
  return {
    /**
     * Callers pass only identities the requesting account owns. Personal identities take part like
     * Businesses: informal sellers often register as "Meu perfil pessoal". Excluding them needs a new
     * product decision in https://app.notion.com/p/43a84301eab3816a87b7dd6e80703f52, not a code review.
     *
     * A referral is credited once and forever the first time an assessment sees it valid: a referred
     * Business that later pauses its Ad or drops WhatsApp keeps its credit, so unlocked levels never close.
     */
    async assess(businesses: AdvertiserProfileData[]): Promise<BusinessReferralProgress[]> {
      return Promise.all(businesses.map(async (business) => {
        const [hasPublishedAd, valid, spent] = await Promise.all([
          store.hasPublishedAd(business.id),
          store.referredBusinesses(business.id).then(referred => validNow(business.id, referred)),
          store.spentPoints(business.id),
        ]);
        const validReferrals = await store.credit({ referrerId: business.id, referred: valid, creditedAt: dependencies.now() });
        const points = pointsPerReferral * (validReferrals + (business.referredBy ? 1 : 0));
        return {
          businessId: business.id,
          hasWhatsapp: hasWhatsappContact(business),
          hasPublishedAd,
          validReferrals,
          points,
          balance: Math.max(0, points - spent),
        };
      }));
    },

    /**
     * Credits the referrer of each given Profile that is valid now. Runs after the referred owner
     * changes an Ad or a Profile, so a referral counts even if the referrer never opens its progress
     * before the referred Business pauses again.
     */
    async creditReferrers(referred: AdvertiserProfileData[]): Promise<void> {
      await Promise.all(referred.filter(profile => profile.referredBy).map(async ({ id, referredBy }) => {
        const stored = await store.referredBusiness(id);
        if (!stored || stored.profile.referredBy !== referredBy) return;
        const valid = await validNow(referredBy!, [stored]);
        if (valid.length) await store.credit({ referrerId: referredBy!, referred: valid, creditedAt: dependencies.now() });
      }));
    },
  };
}

const partnerLimit = 6;
/** Referred profiles read to fill the six slots; non-public ones among them leave slots empty. */
const referredWindow = 24;

export type BusinessReferralPartner = Pick<BusinessPublicData, "id" | "title">;

export interface BusinessReferralPartners {
  referrer?: BusinessReferralPartner;
  /** Newest first, at most six. */
  referred: BusinessReferralPartner[];
}

export interface BusinessReferralPartnerStore {
  getById(id: string): Promise<AdvertiserProfileData | null>;
  /** Profiles whose `referredBy` names this Business, newest first, in one read. */
  newestReferred(referrerId: string, limit: number): Promise<AdvertiserProfileData[]>;
}

/** Lists only partners the public Business catalog shows, and none for a Business it does not show. */
export function createBusinessReferralPartners(dependencies: { store: BusinessReferralPartnerStore; activityAreas: ActiveActivityAreas }) {
  const { store } = dependencies;
  return {
    async read(input: { id: string }): Promise<BusinessReferralPartners> {
      const activityAreas = memoizedActivityAreas(dependencies.activityAreas);
      const asPartner = async (profile: AdvertiserProfileData | null): Promise<BusinessReferralPartner | null> => {
        const business = profile && await toBusiness(profile, activityAreas);
        return business && { id: business.id, title: business.title };
      };
      const [business, referred] = await Promise.all([store.getById(input.id), store.newestReferred(input.id, referredWindow)]);
      const [shown, referrer, ...partners] = await Promise.all([
        asPartner(business),
        business?.referredBy ? store.getById(business.referredBy).then(asPartner) : null,
        ...referred.map(asPartner),
      ]);
      if (!shown) return { referred: [] };
      return {
        ...(referrer ? { referrer } : {}),
        referred: partners.filter(partner => partner !== null).slice(0, partnerLimit),
      };
    },
  };
}
