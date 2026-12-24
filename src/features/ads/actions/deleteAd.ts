"use server";

import { revalidatePath, updateTag } from "next/cache";
import { notFound, unauthorized } from "next/navigation";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { adListingTags } from "@tudomacae/ads";
import type { AdData } from "@tudomacae/ads/types";
import { AdOperationError } from "@tudomacae/ads/operationError";
import { publicImageRuntimeContext } from "@/integrations/public-images/runtimeContext";
import { deleteAdUseCase } from "../../../integrations/ads/use-cases/deleteAdUseCase";
import { verifyAdOwnershipUseCase } from "../../../integrations/ads/use-cases/verifyAdOwnershipUseCase";

function refreshPages(ad: AdData) {
  revalidatePath("/");
  revalidatePath("/minha-conta/anuncios");
  updateTag("ads");
  revalidatePath(`/anuncio/${ad.id}`);
  if (ad.advertiserProfileId)
    updateTag(`ads-by-profile-${ad.advertiserProfileId}`);

  updateTag(`ad-${ad.id}`);
  for (const tag of adListingTags(ad)) {
    updateTag(tag);
  }
}

type DeleteAdOutcome = { success: true; byAdministrator: boolean } | { success: false; reasonRequired: boolean; error: string };

/** An administrator deleting someone else's ad must give the reason its owner receives. */
export async function deleteAd(adId: string, reason?: string): Promise<DeleteAdOutcome> {
  const user = await getCurrentUser();
  if (!user) {
    return unauthorized();
  }

  try {
    // Verify ownership (will throw if not authorized)
    const ad = await verifyAdOwnershipUseCase({
      id: adId,
      userId: user.uid,
      isAdmin: user.isAdmin,
    });

    await deleteAdUseCase({ id: adId, ...(reason?.trim() ? { reason } : {}) });

    refreshPages(ad);

    return { success: true, byAdministrator: user.isAdmin };
  }
  catch (error) {
    if (error instanceof AdOperationError && (error.code === "reason-required" || error.code === "conflict"))
      return { success: false, reasonRequired: error.code === "reason-required", error: error.message };
    if (error instanceof Error && error.message === "Ad not found") {
      return notFound();
    }
    console.error(JSON.stringify({
      event: "ad-delete",
      ...publicImageRuntimeContext(),
      outcome: "failed",
      cause: "unexpected",
      correlationId: crypto.randomUUID(),
    }));
    throw new Error("Failed to delete ad");
  }
}
