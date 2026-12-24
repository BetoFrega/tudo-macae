import { businessClaimPath, businessClaimPreviewPath } from "@tudomacae/advertiser-identity/businessPresentation";
import { businessClaimPreviewVisible } from "@/integrations/advertiser-identity/businessClaimVisibility";

/** Reads the release without needing the Business, so a page can read both at once. The result says where "Assumir esta página" leads: the comparison while the release is on, the claim itself otherwise. */
export async function releasedClaimEntryPath() {
  const previewReleased = await businessClaimPreviewVisible();
  return (business: { id: string; title: string }) => previewReleased ? `${businessClaimPreviewPath(business)}?origem=business_profile` : businessClaimPath(business);
}
