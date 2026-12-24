"use server";

import { updateTag } from "next/cache";
import { requireAdministrator } from "@/features/authentication/requireAdministrator";
import { updateSubcategoryUseCase } from "@/packages/classifieds-api";
import type { UpdateSubcategoryInput } from "@tudomacae/categories/validation";
import { invalidateActivityAreaAdvertisers } from "@/features/advertiser-profile/actions/invalidateActivityAreaAdvertisers";

export async function updateSubcategory(params: UpdateSubcategoryInput) {
  await requireAdministrator();

  try {
    await updateSubcategoryUseCase(params);
    updateTag("categories");
    invalidateActivityAreaAdvertisers([params]);
    return { success: true };
  }
  catch (error) {
    console.error("Error updating subcategory:", error);
    return { success: false, error: "Failed to update subcategory" };
  }
}
