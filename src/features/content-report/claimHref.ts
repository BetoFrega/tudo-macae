import { businessClaimPath } from "@tudomacae/advertiser-identity/businessPresentation";
import { businessContestOpen } from "@/features/business-claim/BusinessContestLink";
import { releasedClaimEntryPath } from "@/features/business-claim/releasedClaimEntryPath";

/** Where "Assumir esta página" leads: the claim of a page nobody administers, or the contest of a claimed one. Any other page has none. */
export async function claimHref(business: { id: string; title: string; isClaimable?: boolean | undefined }) {
  if (business.isClaimable === true) return (await releasedClaimEntryPath())(business);
  return await businessContestOpen(business.id) ? businessClaimPath(business) : undefined;
}
