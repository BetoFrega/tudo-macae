export { createBusinessReferralPartners, createBusinessReferralProgress, referrerIdFrom } from "./lib/businessReferrals";
export type { BusinessReferralPartner, BusinessReferralPartners, BusinessReferralPartnerStore, BusinessReferralProgress, BusinessReferralStore, ReferredBusiness } from "./lib/businessReferrals";
export { createBusinessReferralInvites } from "./lib/businessReferralInvites";
export type { BusinessReferralInviteSources } from "./lib/businessReferralInvites";

/** Query parameter and first-party cookie that carry the referring Business id; the first referral a visitor follows wins. */
export const referralParameter = "indicacao";
export const referralCookieMaxAgeSeconds = 30 * 24 * 60 * 60;
