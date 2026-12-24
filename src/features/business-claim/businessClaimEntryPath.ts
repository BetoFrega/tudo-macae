import { businessClaimPath, businessClaimPreviewPath } from "@tudomacae/advertiser-identity/businessPresentation";
import { businessClaimPreviewVisible } from "@/integrations/advertiser-identity/businessClaimVisibility";

/** Where "Assumir esta página" leads: the comparison while its release is on, the claim itself otherwise. */
export async function businessClaimEntryPath(business: { id: string; title: string }) {
  return await businessClaimPreviewVisible() ? `${businessClaimPreviewPath(business)}?origem=business_profile` : businessClaimPath(business);
}
