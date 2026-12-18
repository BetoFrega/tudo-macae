import { readFlagshipFlag } from "@/integrations/release-control/flagshipFlag";
import { createReleaseVisibility } from "./releaseVisibility";

/** Exposes the owner's referral progress and invite, and the partners on the public Business page. The flag lives in Cloudflare Flagship (app `tudo-macae`); off, unavailable or unknown keeps them hidden. */
export const businessReferralProgramVisible = createReleaseVisibility({
  flagKey: "business-referral-program",
  event: "business_referral_program_visibility_flag",
  context: "business-referral-progress",
  read: readFlagshipFlag,
});
