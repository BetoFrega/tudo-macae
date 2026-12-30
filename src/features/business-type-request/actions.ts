"use server";

import { revalidatePath, updateTag } from "next/cache";
import type { BusinessTypeDecision } from "@tudomacae/advertiser-identity/businessTypeRequest";
import { invalidateActivityAreaAdvertisers } from "@/features/advertiser-profile/actions/invalidateActivityAreaAdvertisers";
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

/** The admin form names a new type, or picks one that exists as `category:subcategory`. */
function decisionFrom(form: FormData): BusinessTypeDecision {
  const text = (key: string) => {
    const value = form.get(key);
    return typeof value === "string" ? value : "";
  };
  if (form.get("kind") === "create") return { kind: "create", categoryId: text("categoryId"), name: text("name") };
  const [categoryId = "", subcategoryId = ""] = text("area").split(":");
  return { kind: "existing", categoryId, subcategoryId, keepName: form.get("keepName") === "on" };
}

export async function decideBusinessTypeRequest(businessId: string, requestedAt: number, _: { error?: string }, form: FormData): Promise<{ error?: string }> {
  await requireAdministrator();
  try {
    const { previous, current } = await businessTypeRequests.decide(businessId, requestedAt, decisionFrom(form));
    invalidateActivityAreaAdvertisers([...previous, ...current]);
  }
  catch (error) {
    console.error(JSON.stringify({ severity: "ERROR", event: "business_type_decision_failed", businessId, error: error instanceof Error ? error.name : "unknown" }));
    return { error: "Não deu para mudar o tipo. Se o pedido mudou, recarregue a página. Se o tipo não aceita mais nomes, desmarque a caixa. Se o nome já existe, escolha o tipo na lista. Se a página já tem três tipos, tire um antes." };
  }
  // A decision may create a type or give one another name, so the public taxonomy changes too.
  updateTag("categories");
  updateTag(`advertiser-profile-${businessId}`);
  revalidatePath("/admin/categorias");
  return {};
}
