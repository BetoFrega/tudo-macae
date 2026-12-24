"use server";

import {
  assertEmailAllowsPublication,
  PublicationRequirementError,
} from "@tudomacae/ads/publicationEligibility";

import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { refreshAdPages } from "../refreshAdPages";
import { setAdStatus } from "@/integrations/ads/mutation";
import type { AdStatus } from "@tudomacae/ads/types";
import {
  activationIssueFromError,
  isOwnerConflict,
  type UpdateAdStatusResult,
} from "../activationRecovery";
import { verifyAdOwnershipUseCase } from "../../../integrations/ads/use-cases/verifyAdOwnershipUseCase";

export async function updateAdStatus(adId: string, status: AdStatus): Promise<UpdateAdStatusResult> {
  // Verify user is authenticated
  const user = await getCurrentUser();
  if (!user) {
    throw new Error(
      "Unauthorized: User must be logged in to update an ad status",
    );
  }

  // Verify ownership (will throw if not authorized)
  const verifiedAd = await verifyAdOwnershipUseCase({
    id: adId,
    userId: user.uid,
    isAdmin: user.isAdmin,
  });
  const advertiserProfileId = verifiedAd.advertiserProfileId;

  try {
    assertEmailAllowsPublication(user.emailVerified, verifiedAd.status, status);

    await setAdStatus({
      id: adId,
      status,
    });
  }
  catch (error) {
    if (!(error instanceof PublicationRequirementError) && !isOwnerConflict(error)) {
      console.error("Error updating ad status:", error);
    }
    return activationIssueFromError(error, {
      adId,
      advertiserProfileId,
      technicalMessage: "Não foi possível atualizar o anúncio. Tente novamente.",
    });
  }

  try {
    refreshAdPages(adId, verifiedAd);
  }
  catch (error) {
    console.error("Error refreshing Ad listings:", error);
    return activationIssueFromError(error, {
      adId,
      technicalMessage: "O anúncio foi atualizado, mas não foi possível confirmar as listagens. Tente novamente.",
    });
  }
  return { success: true, status };
}
