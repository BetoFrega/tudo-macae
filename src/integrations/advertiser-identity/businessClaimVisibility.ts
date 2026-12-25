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

/** Exposes taking a page with a message from its published WhatsApp, and following an open request from the public page. Off, unavailable or unknown keeps only the reviewed request. */
export const businessClaimWhatsappVisible = createReleaseVisibility({
  flagKey: "business-claim-whatsapp",
  event: "business_claim_whatsapp_visibility_flag",
  context: "business-claim-whatsapp",
  read: readFlagshipFlag,
});

/** Exposes "Esta página é sua?", where an owner compares the page before the claim. Off, unavailable or unknown keeps "Assumir esta página" on the claim itself. */
export const businessClaimPreviewVisible = createReleaseVisibility({
  flagKey: "business-claim-preview",
  event: "business_claim_preview_visibility_flag",
  context: "business-claim-preview",
  read: readFlagshipFlag,
});
