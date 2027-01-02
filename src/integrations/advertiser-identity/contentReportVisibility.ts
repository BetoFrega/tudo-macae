import { readFlagshipFlag } from "@/integrations/release-control/flagshipFlag";
import { contentModerationVisible } from "./contentModerationVisibility";
import { createReleaseVisibility } from "./releaseVisibility";

const contentReportsReleased = createReleaseVisibility({
  flagKey: "content-reports",
  event: "content_reports_visibility_flag",
  context: "content-reports",
  read: readFlagshipFlag,
});

/**
 * Exposes reporting a Negócio or an Anúncio. The flag lives in Cloudflare Flagship (app `tudo-macae`); off, unavailable or unknown hides the form, while administrators can still open and close the reports already received.
 * The form promises that intimate content leaves the site at once, so it also needs the `content-moderation` release.
 */
export async function contentReportsVisible() {
  const [reports, moderation] = await Promise.all([contentReportsReleased(), contentModerationVisible()]);
  return reports && moderation;
}
