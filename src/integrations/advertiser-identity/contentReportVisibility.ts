import { readFlagshipFlag } from "@/integrations/release-control/flagshipFlag";
import { createReleaseVisibility } from "./releaseVisibility";

/** Exposes reporting a Negócio or an Anúncio. The flag lives in Cloudflare Flagship (app `tudo-macae`); off, unavailable or unknown hides the form, while administrators can still open and close the reports already received. */
export const contentReportsVisible = createReleaseVisibility({
  flagKey: "content-reports",
  event: "content_reports_visibility_flag",
  context: "content-reports",
  read: readFlagshipFlag,
});
