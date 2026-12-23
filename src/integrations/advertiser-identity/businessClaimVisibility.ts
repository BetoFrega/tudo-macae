import { readFlagshipFlag } from "@/integrations/release-control/flagshipFlag";
import { createReleaseVisibility } from "./releaseVisibility";

/** Exposes the contest of a Business a claim already transferred. The flag lives in Cloudflare Flagship (app `tudo-macae`); off, unavailable or unknown keeps owned pages without the link. */
export const businessClaimContestVisible = createReleaseVisibility({
  flagKey: "business-claim-contest",
  event: "business_claim_contest_visibility_flag",
  context: "business-claim-contest",
  read: readFlagshipFlag,
});

/** Exposes photos as proof inside the claim form. Off, unavailable or unknown keeps the CNPJ-only form. */
export const businessClaimPhotoVisible = createReleaseVisibility({
  flagKey: "business-claim-photo",
  event: "business_claim_photo_visibility_flag",
  context: "business-claim-photo",
  read: readFlagshipFlag,
});
