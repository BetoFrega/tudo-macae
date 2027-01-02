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

/** Each operation answers for every id it receives in one read or write, so the cost does not grow with the Businesses assessed. */
export interface BusinessReferralStore {
  /** Profiles whose `referredBy` names one of these Businesses. */
  referredBusinesses(referrerIds: string[]): Promise<ReferredBusiness[]>;
  /** The Profile as stored now, or null once it is gone. */
  referredBusiness(id: string): Promise<ReferredBusiness | null>;
  /** Which of these Profiles have a published, active Ad, hidden ones included. */
  withPublishedAd(profileIds: string[]): Promise<ReadonlySet<string>>;
  /** Which of these Profiles have a published, active Ad that the public can see. */
  withPublicAd(profileIds: string[]): Promise<ReadonlySet<string>>;
  /**
   * Records each referral not yet credited whose Profile still has the given version, and keeps the
   * first `creditedAt` of the others; then counts the credited referrals of each referrer.
   */
  credit(input: { referrerIds: string[]; referred: ReferralCredit[]; creditedAt: number }): Promise<ReadonlyMap<string, number>>;
  /** Points each Business spent in the points store, summed over every spend still recorded. */
  spentPoints(businessIds: string[]): Promise<ReadonlyMap<string, number>>;
}

export interface ReferralCredit { referrerId: string; id: string; version: string }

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
  async function validNow(referred: ReferredBusiness[], publishedByWrite: ReadonlySet<string> = new Set()): Promise<ReferralCredit[]> {
    const withWhatsapp = referred.filter(({ profile }) => hasWhatsappContact(profile));
    if (!withWhatsapp.length) return [];
    const withAd = await store.withPublicAd(withWhatsapp.map(({ profile }) => profile.id));
    return withWhatsapp.filter(({ profile }) => withAd.has(profile.id) || publishedByWrite.has(profile.id))
      .map(({ profile, version }) => ({ referrerId: profile.referredBy!, id: profile.id, version }));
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
      if (!businesses.length) return [];
      const ids = businesses.map(business => business.id);
      const [published, valid, spent] = await Promise.all([
        store.withPublishedAd(ids),
        store.referredBusinesses(ids).then(validNow),
        store.spentPoints(ids),
      ]);
      const credited = await store.credit({ referrerIds: ids, referred: valid, creditedAt: dependencies.now() });
      return businesses.map((business) => {
        const validReferrals = credited.get(business.id) ?? 0;
        const points = pointsPerReferral * (validReferrals + (business.referredBy ? 1 : 0));
        return {
          businessId: business.id,
          hasWhatsapp: hasWhatsappContact(business),
          hasPublishedAd: published.has(business.id),
          validReferrals,
          points,
          balance: Math.max(0, points - (spent.get(business.id) ?? 0)),
        };
      });
    },

    /** The referred Profiles among these as stored now, with their versions, to read before a write that may make them valid. */
    async referredBefore(profiles: AdvertiserProfileData[]): Promise<ReferredBusiness[]> {
      const stored = await Promise.all(profiles.filter(profile => profile.referredBy).map(profile => store.referredBusiness(profile.id)));
      return stored.filter((business): business is ReferredBusiness => business !== null);
    },

    /**
     * Credits the referrer of each given Profile that is valid now. Runs after the referred owner
     * changes an Ad or a Profile, so a referral counts even if the referrer never opens its progress
     * before the referred Business pauses again.
     *
     * `written` carries what the write itself proved, so a pause right after it cannot hide the moment
     * the referral became valid (#737): `publicAdOf` names Profiles whose Ad the write left public, and
     * `before` holds the Profiles read before the write. credit() skips a Profile whose version changed
     * since that read, so an unchanged one had its WhatsApp when the write committed.
     */
    async creditReferrers(referred: AdvertiserProfileData[], written?: { before: ReferredBusiness[]; publicAdOf: ReadonlySet<string> }): Promise<void> {
      await Promise.all(referred.filter(profile => profile.referredBy).map(async ({ id, referredBy }) => {
        const before = written?.before.find(business => business.profile.id === id);
        const stored = before ?? await store.referredBusiness(id);
        if (!stored || stored.profile.referredBy !== referredBy) return;
        const valid = await validNow([stored], before ? written!.publicAdOf : undefined);
        if (valid.length) await store.credit({ referrerIds: [referredBy!], referred: valid, creditedAt: dependencies.now() });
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
