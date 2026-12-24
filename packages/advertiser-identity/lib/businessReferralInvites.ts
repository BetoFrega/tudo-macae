import type { BusinessPublicData } from "./businessCatalogRules";
import { referrerIdFrom } from "./businessReferrals";

type InvitingBusiness = Pick<BusinessPublicData, "id" | "title">;

export interface BusinessReferralInvite {
  referrerTitle: string;
  signedIn: boolean;
}

export interface BusinessReferralInviteSources {
  programVisible(): Promise<boolean>;
  /** Null for a Business the public catalog does not show. */
  publicBusiness(id: string): Promise<InvitingBusiness | null>;
  /** The visitor, with the Profiles they own; null when neither could be established. */
  viewer(): Promise<{ signedIn: boolean; profileIds: string[] } | null>;
}

export function createBusinessReferralInvites({ programVisible, publicBusiness, viewer }: BusinessReferralInviteSources) {
  /** The public Business named by the link itself. Link previews use it because their readers send no cookies. */
  async function linkedReferrer(link: unknown): Promise<InvitingBusiness | null> {
    const id = referrerIdFrom(link);
    return id && await programVisible() ? publicBusiness(id) : null;
  }

  return {
    linkedReferrer,
    /**
     * Names the Business that will receive the referral: the one the browser already keeps wins over a valid link.
     * A person's own Business never receives it, so its owner, or a visitor who may be its owner, sees no invite.
     */
    async forArrival({ link, kept }: { link: unknown; kept: string | undefined }): Promise<BusinessReferralInvite | null> {
      const linked = await linkedReferrer(link);
      const referrer = !linked || kept === undefined || kept === linked.id ? linked : await linkedReferrer(kept);
      const visitor = referrer && await viewer();
      if (!visitor || visitor.profileIds.includes(referrer.id)) return null;
      return { referrerTitle: referrer.title, signedIn: visitor.signedIn };
    },
  };
}
