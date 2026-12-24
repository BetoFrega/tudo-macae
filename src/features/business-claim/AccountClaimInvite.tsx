import { BusinessClaimInvite } from "@tudomacae/advertiser-identity/presentation";
import { businessClaimPath } from "@tudomacae/advertiser-identity/businessPresentation";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { IdentityAppLink } from "@/integrations/advertiser-identity/rendering";
import { businessClaimWhatsappVisible } from "@/integrations/advertiser-identity/businessClaimVisibility";
import { businessClaims } from "@/packages/classifieds-api/businessClaims";

const openStatuses = new Set<string | undefined>(["pending", "waiting", "suspended"]);

async function hasOpenRequest(businessId: string) {
  if (!await businessClaimWhatsappVisible()) return false;
  if ((await getCurrentUser())?.emailVerified !== true) return false;
  const [own, whatsapp] = await Promise.all([businessClaims.readOwn(businessId), businessClaims.readWhatsapp(businessId)]);
  return [own.claim, whatsapp?.request].some(request => openStatuses.has(request?.status));
}

/** The invite, which leads to `entryPath`, or the way back to the claim for an account whose request is open; a failed read keeps the invite. */
export async function AccountClaimInvite({ business, entryPath }: { business: { id: string; title: string }; entryPath: string }) {
  const requested = await hasOpenRequest(business.id).catch(() => false);
  return <BusinessClaimInvite href={requested ? businessClaimPath(business) : entryPath} Link={IdentityAppLink} requested={requested} />;
}
