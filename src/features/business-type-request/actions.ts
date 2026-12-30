"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { requireAdministrator } from "@/features/authentication/requireAdministrator";
import { businessTypeRequestVisible } from "@/integrations/advertiser-identity/businessTypeRequestVisibility";
import { businessTypeRequests } from "@/packages/classifieds-api/businessTypeRequests";

/** The Worker takes the account from the session and refuses a page it does not own. `false` means the request was not kept. */
export async function requestBusinessType(businessId: string, text: string): Promise<boolean> {
  if (typeof businessId !== "string" || typeof text !== "string" || !await businessTypeRequestVisible() || !await getCurrentUser()) return false;
  try {
    await businessTypeRequests.request(businessId, text);
    return true;
  }
  catch (error) {
    console.error(JSON.stringify({ severity: "ERROR", event: "business_type_request_failed", businessId, error: error instanceof Error ? error.name : "unknown" }));
    return false;
  }
}

export async function closeBusinessTypeRequest(businessId: string) {
  await requireAdministrator();
  await businessTypeRequests.close(businessId);
  revalidatePath("/admin/categorias");
}
