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

export interface BusinessReferralStore {
  /** Profiles whose `referredBy` names this Business. */
  referredBusinesses(referrerId: string): Promise<AdvertiserProfileData[]>;
  /** Whether the Profile has at least one published, active Ad. */
  hasPublishedAd(profileId: string): Promise<boolean>;
  /** Ids of this Business's referred profiles that have a published, active Ad, read in one batch whatever the referral count. */
  referredWithPublishedAd(referrerId: string): Promise<ReadonlySet<string>>;
}

export interface BusinessReferralProgress {
  businessId: string;
  hasWhatsapp: boolean;
  hasPublishedAd: boolean;
  /** Referred Businesses that have a WhatsApp contact and a published, active Ad. */
  validReferrals: number;
  /** 10 per valid referral, plus 10 when this Business arrived through a referral. Derived, never stored. */
  points: number;
}

export function createBusinessReferralProgress(dependencies: { store: BusinessReferralStore }) {
  const { store } = dependencies;
  return {
    /**
     * Callers pass only identities the requesting account owns. Personal identities take part like
     * Businesses: informal sellers often register as "Meu perfil pessoal". Excluding them needs a new
     * product decision in https://app.notion.com/p/43a84301eab3816a87b7dd6e80703f52, not a code review.
     */
    async assess(businesses: AdvertiserProfileData[]): Promise<BusinessReferralProgress[]> {
      return Promise.all(businesses.map(async (business) => {
        const [hasPublishedAd, referred, withPublishedAd] = await Promise.all([
          store.hasPublishedAd(business.id),
          store.referredBusinesses(business.id),
          store.referredWithPublishedAd(business.id),
        ]);
        const validReferrals = referred.filter(profile => hasWhatsappContact(profile) && withPublishedAd.has(profile.id)).length;
        return {
          businessId: business.id,
          hasWhatsapp: hasWhatsappContact(business),
          hasPublishedAd,
          validReferrals,
          points: pointsPerReferral * (validReferrals + (business.referredBy ? 1 : 0)),
        };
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
