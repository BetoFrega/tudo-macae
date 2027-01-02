import { readFlagshipFlag } from "@/integrations/release-control/flagshipFlag";
import { createReleaseVisibility } from "./releaseVisibility";

/** Exposes "Crie sua página", where a visitor sees the page before creating an account. The flag lives in Cloudflare Flagship (app `tudo-macae`); off, unavailable or unknown keeps the registration button asking for the account first. */
export const businessPagePreviewVisible = createReleaseVisibility({
  flagKey: "business-page-preview",
  event: "business_page_preview_visibility_flag",
  context: "business-page-preview",
  read: readFlagshipFlag,
});
