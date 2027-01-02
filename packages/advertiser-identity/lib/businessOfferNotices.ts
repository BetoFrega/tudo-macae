import type { AdvertiserProfileData } from "../model";
import { AdvertiserProfileAccessError } from "./advertiserProfileRules";
import type { BusinessReferralProgress } from "./businessReferrals";
import { toBusiness, type ActiveActivityAreas } from "./businessCatalogRules";

/** The points store's only item: one e-mail to the accounts that favorited the Business, about one of its Ads. */
export const offerNoticePrice = 10;
/** A Business sends at most one notice in any window of this length, counted from its last send. */
export const offerNoticeInterval = 7 * 24 * 60 * 60 * 1000;
/**
 * A spend whose delivery has not finished this long after it was recorded belongs to a delivery that
 * stopped before recording its end, and holds neither its points nor the week. It must exceed the
 * longest delivery: each message gets at most 2 s (`sendMail` in `apps/api-worker/index.ts`), and
 * Cloudflare stops work that outlives the response 30 s after it.
 */
export const offerNoticeDeliveryWindow = 60 * 1000;
/**
 * The most messages one notice writes, chosen by the product owner to keep the account's daily mail
 * quota, shared with sign-up confirmation and password recovery, safe. Raising it needs that quota
 * known and the product owner's approval; the Workers subrequest limit (10,000) is far above it.
 */
export const offerNoticeRecipientLimit = 100;
/** A notice announces a new Ad: one published at most this long ago, and only once (#709). */
export const offerNoticeNewAdWindow = 7 * 24 * 60 * 60 * 1000;

export interface OfferNoticeAd {
  id: string;
  title: string;
  slug: string;
  businessId: string;
  /** Active, fully published and not being deleted: the state in which the public page shows it. */
  published: boolean;
  /** Moderation hid the Ad or its Business. The owner may not know of the hide, so only a neutral refusal says so. */
  hidden: boolean;
  /** When the Ad was published; Ads published before the platform kept that instant use their creation, which is never later. */
  publishedAt: number;
  photoPath?: string | undefined;
}

/** An account that favorited the Business, with what the notice policy needs to decide whether to write to it. */
export interface OfferNoticeCandidate {
  userId: string;
  email?: string | undefined;
  emailVerified: boolean;
  consent?: { granted: boolean; unsubscribeToken: string } | undefined;
}

export interface OfferNoticeSpend {
  id: string;
  businessId: string;
  adId: string;
  points: number;
  recipients: number;
  spentAt: number;
  /** Set once delivery ends with at least one message that may have left; absent while delivering or after a delivery stopped before its end. */
  deliveredAt?: number | undefined;
}

export interface BusinessOfferNoticeStore {
  ad(id: string): Promise<OfferNoticeAd | null>;
  business(id: string): Promise<AdvertiserProfileData | null>;
  /** Accounts that favorited the Business, read in a bounded number of round trips whatever their count. */
  favoriters(businessId: string): Promise<OfferNoticeCandidate[]>;
  /** The account's confirmed e-mail address, where the owner's copy goes. */
  confirmedAddress(userId: string): Promise<string | undefined>;
  lastSpentAt(businessId: string): Promise<number | undefined>;
  /** Whether any spend, finished or still delivering, already announced the Ad. */
  announced(adId: string): Promise<boolean>;
  findSpend(id: string): Promise<OfferNoticeSpend | null>;
  /**
   * Records the spend only while, in the same statement, `earned` minus every recorded spend of the
   * Business still covers it, no spend of the Business is newer than `notBefore` and no spend announced
   * the same Ad; an existing `id` records nothing. Answers whether this call recorded it.
   */
  spend(spend: OfferNoticeSpend, guard: { earned: number; notBefore: number }): Promise<boolean>;
  /** Removes a spend whose notice reached nobody, returning its points and its weekly slot. */
  refund(id: string): Promise<void>;
  /** Marks the delivery finished, keeping how many messages may have left, so a repeated press reports that count. */
  finish(id: string, delivery: { recipients: number; deliveredAt: number }): Promise<void>;
  /**
   * Gives back the points and the week of the Business's spends whose delivery never finished and that were recorded at or
   * before `staleBefore`, keeping their Ads announced; answers how many it gave back.
   */
  releaseUnfinished(businessId: string, staleBefore: number): Promise<number>;
}

export interface OfferNoticeMessage {
  to: string;
  businessTitle: string;
  ad: Pick<OfferNoticeAd, "id" | "title" | "slug" | "photoPath">;
  /** Absent on the owner's copy, which is not sent under the offers consent. */
  unsubscribeToken?: string | undefined;
}

/** `unavailable` is the neutral answer for an Ad or Business hidden by moderation: it never says why. */
export type OfferNoticeRefusal = "unavailable" | "not-new" | "already-announced" | "no-recipients" | "insufficient-points" | "weekly-limit";

export interface OfferNoticeQuote {
  businessId: string;
  businessTitle: string;
  adId: string;
  adTitle: string;
  price: number;
  balance: number;
  recipients: number;
  /** Present while the weekly limit holds: the first instant a new notice is allowed. */
  nextAvailableAt?: number;
  /** Absent when the owner can send now. */
  refusal?: OfferNoticeRefusal;
}

export type OfferNoticeResult =
  /** The points are spent and the messages leave after the response; they return only if the mail service refuses every message. */
  | { outcome: "sending"; recipients: number; balance: number }
  /** A repeated press whose delivery ended: `recipients` counts the messages that may have left. */
  | { outcome: "sent"; recipients: number; balance: number }
  | { outcome: "refused"; quote: OfferNoticeQuote }
  /** A repeated press whose delivery stopped before recording its end; the points were returned. */
  | { outcome: "undelivered" }
  /** The same press is still delivering; repeating it later answers how it ended. */
  | { outcome: "pending" };

/**
 * How one notice's delivery ended. `uncertain` counts messages whose send was abandoned at its deadline:
 * the mail service may still deliver them, so they keep the spend like accepted ones.
 */
export interface OfferNoticeDelivery {
  businessId: string;
  adId: string;
  ownerId: string;
  accepted: number;
  uncertain: number;
  /** Why each refused message failed, for the log to name the cause. */
  refusals: unknown[];
  /** Why the owner's copy did not leave; the copy never counts in `accepted`, `uncertain` or `refusals`. */
  copyFailure?: unknown;
}

/** Only an account that agreed to offers, with a confirmed address, other than the owner, may receive the notice. */
function eligibleOf(candidates: OfferNoticeCandidate[], ownerId: string | undefined) {
  const eligible = candidates.filter(candidate => candidate.consent?.granted === true && candidate.emailVerified && Boolean(candidate.email) && candidate.userId !== ownerId);
  return eligible.map(candidate => ({ to: candidate.email!, unsubscribeToken: candidate.consent!.unsubscribeToken }));
}

/** The eligible accounts of one notice, up to the recipient limit. */
function recipientsOf(candidates: OfferNoticeCandidate[], ownerId: string | undefined) {
  return eligibleOf(candidates, ownerId).slice(0, offerNoticeRecipientLimit);
}

/** The Ad's own refusals come first: no favorite, balance or week makes an old or announced Ad new again. */
function refusalOf(quote: Omit<OfferNoticeQuote, "refusal">, ad: { isNew: boolean; announced: boolean }): OfferNoticeRefusal | undefined {
  if (ad.announced) return "already-announced";
  if (!ad.isNew) return "not-new";
  if (quote.recipients === 0) return "no-recipients";
  if (quote.nextAvailableAt !== undefined) return "weekly-limit";
  return quote.balance < quote.price ? "insufficient-points" : undefined;
}

export function createBusinessOfferNotices(dependencies: {
  store: BusinessOfferNoticeStore;
  /** The owner's referral progress, which credits referrals before it reports earned points and balance. */
  progress: { assess(businesses: AdvertiserProfileData[]): Promise<BusinessReferralProgress[]> };
  /** Resolves `uncertain` when the send was abandoned at its deadline, and rejects when the mail service refused the message. */
  deliver(message: OfferNoticeMessage): Promise<"accepted" | "uncertain">;
  /** Runs the delivery after the response where the runtime allows it, so a client that stops waiting does not stop it. */
  /** `notice` names the press, so a delivery that fails to record its end can still be found. */
  afterResponse(delivery: Promise<OfferNoticeDelivery>, notice: { businessId: string; adId: string; idempotencyKey: string }): Promise<void>;
  /** A delivery that stopped before recording its end was released; it may have sent messages. */
  released(report: { businessId: string; spends: number }): void;
  /** The catalog's active activity areas: a Business outside the public catalog cannot be announced. */
  activityAreas: ActiveActivityAreas;
  now(): number;
}) {
  const { store } = dependencies;

  /**
   * Only the current owner of the Ad's Business, with the Ad published, reaches a notice; anything else is not found.
   * The Business decides, not the Ad's creator, because a claimed Business keeps Ads its earlier owner wrote.
   * A moderation hide is refused, never not found.
   */
  async function owned(input: { adId: string; ownerId: string }) {
    const ad = await store.ad(input.adId);
    const business = ad && await store.business(ad.businessId);
    if (!ad?.published || business?.userId !== input.ownerId) throw new AdvertiserProfileAccessError("not-found");
    return { ad, business };
  }

  async function release(businessId: string) {
    const spends = await store.releaseUnfinished(businessId, dependencies.now() - offerNoticeDeliveryWindow);
    if (spends > 0) dependencies.released({ businessId, spends });
  }

  /**
   * Content hidden by moderation, or a Business the public catalog no longer shows, answers before any read of
   * favorites, accounts or balance: the neutral sentence must not depend on those stores, and the zeros are never shown.
   * Favorites follows the same catalog rule, so a notice never reaches someone whose list no longer shows the Business.
   */
  async function announceable(ad: OfferNoticeAd, business: AdvertiserProfileData) {
    return !ad.hidden && await toBusiness(business, dependencies.activityAreas) !== null;
  }

  function unavailable(ad: OfferNoticeAd, business: AdvertiserProfileData): OfferNoticeQuote {
    return { businessId: business.id, businessTitle: business.title, adId: ad.id, adTitle: ad.title, price: offerNoticePrice, balance: 0, recipients: 0, refusal: "unavailable" };
  }

  async function assess(ad: OfferNoticeAd, business: AdvertiserProfileData) {
    await release(business.id);
    const [[progress], candidates, lastSpentAt, announced] = await Promise.all([
      dependencies.progress.assess([business]), store.favoriters(business.id), store.lastSpentAt(business.id), store.announced(ad.id),
    ]);
    const recipients = recipientsOf(candidates, business.userId);
    const nextAvailableAt = lastSpentAt === undefined ? undefined : lastSpentAt + offerNoticeInterval;
    const base = {
      businessId: business.id, businessTitle: business.title, adId: ad.id, adTitle: ad.title, price: offerNoticePrice,
      balance: progress!.balance, recipients: recipients.length,
      ...(nextAvailableAt !== undefined && nextAvailableAt > dependencies.now() ? { nextAvailableAt } : {}),
    };
    const refusal = refusalOf(base, { isNew: dependencies.now() - ad.publishedAt <= offerNoticeNewAdWindow, announced });
    return { quote: { ...base, ...(refusal ? { refusal } : {}) } as OfferNoticeQuote, recipients, earned: progress!.points };
  }

  /** A key already spent answers with that spend; a key another Business spent is not found. */
  async function earlierSpend(key: string, businessId: string) {
    const spend = await store.findSpend(key);
    if (spend && spend.businessId !== businessId) throw new AdvertiserProfileAccessError("not-found");
    return spend;
  }

  /** The owner's copy of the notice. Its failure is reported, never thrown: it decides nothing about the spend. */
  async function sendCopy(ownerId: string, content: Pick<OfferNoticeMessage, "businessTitle" | "ad">): Promise<unknown> {
    try {
      const to = await store.confirmedAddress(ownerId);
      if (to) await dependencies.deliver({ to, ...content });
      return undefined;
    }
    catch (error) {
      return error ?? new Error("unknown");
    }
  }

  /**
   * Keeps the spend while any message may have left; only a notice the mail service refused entirely, or one whose
   * every recipient withdrew consent or the favorite since the quote, returns it. The consents are read again right
   * before the mail service is called, so a revocation recorded while the spend was written stops its message (#736).
   */
  async function deliverAll(spend: OfferNoticeSpend, ad: OfferNoticeAd, business: AdvertiserProfileData, ownerId: string, quoted: ReturnType<typeof recipientsOf>): Promise<OfferNoticeDelivery> {
    const eligible = new Set(eligibleOf(await store.favoriters(business.id), ownerId).map(recipient => recipient.unsubscribeToken));
    const recipients = quoted.filter(recipient => eligible.has(recipient.unsubscribeToken));
    const content = { businessTitle: business.title, ad: { id: ad.id, title: ad.title, slug: ad.slug, photoPath: ad.photoPath } };
    const results = await Promise.allSettled(recipients.map(recipient => dependencies.deliver({ ...recipient, ...content })));
    const count = (value: "accepted" | "uncertain") => results.filter(result => result.status === "fulfilled" && result.value === value).length;
    const refusals = results.flatMap(result => (result.status === "rejected" ? [result.reason] : []));
    const accepted = count("accepted");
    const uncertain = count("uncertain");
    const mayHaveLeft = accepted + uncertain;
    if (mayHaveLeft === 0) await store.refund(spend.id);
    else await store.finish(spend.id, { recipients: mayHaveLeft, deliveredAt: dependencies.now() });
    // A copy of a notice that reached nobody would tell the owner it had gone out.
    const copyFailure = mayHaveLeft === 0 ? undefined : await sendCopy(ownerId, content);
    return { businessId: business.id, adId: ad.id, ownerId, accepted, uncertain, refusals, ...(copyFailure === undefined ? {} : { copyFailure }) };
  }

  return {
    async quote(input: { adId: string; ownerId: string }): Promise<OfferNoticeQuote> {
      const { ad, business } = await owned(input);
      return await announceable(ad, business) ? (await assess(ad, business)).quote : unavailable(ad, business);
    },

    /**
     * `idempotencyKey` names one press of the confirm button: repeating it never charges or sends twice.
     * A repeat while that press is still delivering answers pending; once its delivery window passes
     * unfinished, the repeat releases it and answers undelivered.
     */
    async send(input: { adId: string; ownerId: string; idempotencyKey: string }): Promise<OfferNoticeResult> {
      const { ad, business } = await owned(input);
      if (!await announceable(ad, business)) return { outcome: "refused", quote: unavailable(ad, business) };
      const earlier = await earlierSpend(input.idempotencyKey, business.id);
      if (earlier && earlier.deliveredAt === undefined) {
        if (earlier.spentAt > dependencies.now() - offerNoticeDeliveryWindow) return { outcome: "pending" };
        await release(business.id);
        return { outcome: "undelivered" };
      }
      const { quote, recipients, earned } = await assess(ad, business);
      const replayed = (spend: OfferNoticeSpend): OfferNoticeResult => ({ outcome: "sent", recipients: spend.recipients, balance: quote.balance });
      if (earlier) return replayed(earlier);
      if (quote.refusal) return { outcome: "refused", quote };
      const spentAt = dependencies.now();
      const spend = { id: input.idempotencyKey, businessId: business.id, adId: ad.id, points: offerNoticePrice, recipients: recipients.length, spentAt };
      if (!await store.spend(spend, { earned, notBefore: spentAt - offerNoticeInterval })) {
        const concurrent = await earlierSpend(input.idempotencyKey, business.id);
        // The quote above predates the winning spend, so a replay reads the balance again.
        if (concurrent) return concurrent.deliveredAt === undefined ? { outcome: "pending" } : { outcome: "sent", recipients: concurrent.recipients, balance: (await assess(ad, business)).quote.balance };
        return { outcome: "refused", quote: (await assess(ad, business)).quote };
      }
      await dependencies.afterResponse(deliverAll(spend, ad, business, input.ownerId, recipients), { businessId: business.id, adId: ad.id, idempotencyKey: spend.id });
      return { outcome: "sending", recipients: recipients.length, balance: Math.max(0, quote.balance - offerNoticePrice) };
    },
  };
}
