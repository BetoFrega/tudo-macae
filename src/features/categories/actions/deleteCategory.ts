"use server";

import { updateTag } from "next/cache";
import { requireAdministrator } from "@/features/authentication/requireAdministrator";
import { deleteCategoryUseCase } from "@/packages/classifieds-api";
import type { DeleteCategoryInput } from "@tudomacae/categories/validation";

export async function deleteCategory(params: DeleteCategoryInput) {
  await requireAdministrator();

  try {
    await deleteCategoryUseCase(params);
    return { success: true };
  }
  catch (error) {
    console.error("Error deleting category:", error);
    return { success: false, error: "Failed to delete category" };
  }
  finally {
    // A partial deletion already closes profile discovery for this Category.
    updateTag("categories");
  }
}
