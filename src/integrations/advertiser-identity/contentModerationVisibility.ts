import { readFlagshipFlag } from "@/integrations/release-control/flagshipFlag";
import { createReleaseVisibility } from "./releaseVisibility";

/** Exposes hiding content and the administrative history. The flag lives in Cloudflare Flagship (app `tudo-macae`); off, unavailable or unknown keeps both out of the panel, while content already hidden can still be restored. */
export const contentModerationVisible = createReleaseVisibility({
  flagKey: "content-moderation",
  event: "content_moderation_visibility_flag",
  context: "content-moderation",
  read: readFlagshipFlag,
});
