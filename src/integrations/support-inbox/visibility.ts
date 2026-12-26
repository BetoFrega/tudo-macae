import { readFlagshipFlag } from "@/integrations/release-control/flagshipFlag";
import { createReleaseVisibility } from "@/integrations/advertiser-identity/releaseVisibility";

/** Exposes the WhatsApp conversations to administrators. The flag lives in Cloudflare Flagship (app `tudo-macae`), and the API Worker reads it too: off, it stores and sends nothing. */
export const supportInboxVisible = createReleaseVisibility({
  flagKey: "whatsapp-support-inbox",
  event: "support_inbox_visibility_flag",
  context: "support-inbox",
  read: readFlagshipFlag,
});
