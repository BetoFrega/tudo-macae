"use server";

import { updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdministrator } from "@/features/authentication/requireAdministrator";
import { CategoryManagementError, updateManagedCategoryUseCase } from "@/packages/classifieds-api";
import type { z } from "zod";
import type { updateCategoryInputSchema } from "@tudomacae/categories/categoryManagement";

type UpdateCategoryInput = z.input<typeof updateCategoryInputSchema>;

export async function updateCategory(params: UpdateCategoryInput) {
  await requireAdministrator();

  try {
    await updateManagedCategoryUseCase(params);
    updateTag("categories");
  }
  catch (error) {
    console.error("Error updating category:", error);
    if (error instanceof CategoryManagementError) {
      return { success: false, error: error.message };
    }
    return { success: false, error: "Failed to update category" };
  }
  redirect("/admin/categorias");
}
