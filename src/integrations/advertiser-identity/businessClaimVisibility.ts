import { readFlagshipFlag } from "@/integrations/release-control/flagshipFlag";
import { createReleaseVisibility } from "./releaseVisibility";

const businessClaimFlagKey = "business-claim";

/** Exposes the owner's claim of a claimable Business. The flag lives in Cloudflare Flagship (app `tudo-macae`); off, unavailable or unknown keeps it hidden. */
export const businessClaimVisible = createReleaseVisibility({
  flagKey: businessClaimFlagKey,
  event: "business_claim_visibility_flag",
  context: "business-claim-entry",
  read: readFlagshipFlag,
});

/** Exposes the contest of a Business a claim already transferred. Needs `business-claim` on as well; off, unavailable or unknown keeps owned pages without the link. */
export const businessClaimContestVisible = createReleaseVisibility({
  flagKey: "business-claim-contest",
  event: "business_claim_contest_visibility_flag",
  context: "business-claim-contest",
  read: readFlagshipFlag,
});

/** Exposes photos as proof inside the claim form. Needs `business-claim` on as well; off, unavailable or unknown keeps the CNPJ-only form. */
export const businessClaimPhotoVisible = createReleaseVisibility({
  flagKey: "business-claim-photo",
  event: "business_claim_photo_visibility_flag",
  context: "business-claim-photo",
  read: readFlagshipFlag,
});
