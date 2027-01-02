import { readFlagshipFlag } from "@/integrations/release-control/flagshipFlag";
import { createReleaseVisibility } from "./releaseVisibility";

/** Exposes the points balance, the new-ad notice and the offers consent at signup and in Minha conta. The flag lives in Cloudflare Flagship (app `tudo-macae`); off, unavailable or unknown keeps them hidden. */
export const businessPointsStoreVisible = createReleaseVisibility({
  flagKey: "business-points-store",
  event: "business_points_store_visibility_flag",
  context: "business-points-store",
  read: readFlagshipFlag,
});
