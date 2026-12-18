"use server";

import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { businessReferralProgramVisible } from "@/integrations/advertiser-identity/businessReferralVisibility";
import { businessFavorites } from "@/packages/classifieds-api/businessFavorites";

type BusinessFavoriteResult = { status: "saved"; favorited: boolean } | { status: "signed-out" } | { status: "error" };

/** The Worker takes the account from the session and refuses a Business the public catalog does not show. */
export async function setBusinessFavorite(businessId: string, favorited: boolean): Promise<BusinessFavoriteResult> {
  if (typeof businessId !== "string" || typeof favorited !== "boolean" || !await businessReferralProgramVisible()) return { status: "error" };
  if (!await getCurrentUser()) return { status: "signed-out" };
  try {
    const result = favorited ? await businessFavorites.add(businessId) : await businessFavorites.remove(businessId);
    return { status: "saved", favorited: result.favorited };
  }
  catch {
    return { status: "error" };
  }
}
