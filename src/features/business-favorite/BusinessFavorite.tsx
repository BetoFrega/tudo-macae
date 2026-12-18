import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { businessReferralProgramVisible } from "@/integrations/advertiser-identity/businessReferralVisibility";
import { businessFavorites } from "@/packages/classifieds-api/businessFavorites";
import { BusinessFavoriteButton } from "./BusinessFavoriteButton";

/** Hidden while the release is off; a failed status read hides the button rather than the page. */
export async function BusinessFavorite({ businessId }: { businessId: string }) {
  if (!await businessReferralProgramVisible()) return null;
  const signedIn = Boolean(await getCurrentUser());
  let favorited = false;
  if (signedIn) {
    try {
      favorited = (await businessFavorites.status(businessId)).favorited;
    }
    catch { return null; }
  }
  // A sign-in or a saved change re-renders this with new values; the key starts the button from them.
  return <BusinessFavoriteButton key={`${signedIn}:${favorited}`} businessId={businessId} signedIn={signedIn} initialFavorited={favorited} />;
}
