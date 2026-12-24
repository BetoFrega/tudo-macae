"use server";

import { notFound, unauthorized } from "next/navigation";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { refreshAdPages } from "../refreshAdPages";
import { AdOperationError } from "@tudomacae/ads/operationError";
import { publicImageRuntimeContext } from "@/integrations/public-images/runtimeContext";
import { deleteAdUseCase } from "../../../integrations/ads/use-cases/deleteAdUseCase";
import { verifyAdOwnershipUseCase } from "../../../integrations/ads/use-cases/verifyAdOwnershipUseCase";

type DeleteAdOutcome = { success: true; byAdministrator: boolean } | { success: false; reasonRequired: true; error: string };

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

    refreshAdPages(adId, ad);

    return { success: true, byAdministrator: user.isAdmin };
  }
  catch (error) {
    if (error instanceof AdOperationError && error.code === "reason-required") return { success: false, reasonRequired: true, error: error.message };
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
