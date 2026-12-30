import { readFlagshipFlag } from "@/integrations/release-control/flagshipFlag";
import { createReleaseVisibility } from "./releaseVisibility";

/** Lets whoever publishes through the preview ask for a missing type. The flag lives in Cloudflare Flagship (app `tudo-macae`); off, unavailable or unknown keeps the field hidden. */
export const businessTypeRequestVisible = createReleaseVisibility({
  flagKey: "business-type-request",
  event: "business_type_request_visibility_flag",
  context: "business-type-request",
  read: readFlagshipFlag,
});
