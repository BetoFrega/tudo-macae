"use server";

import { randomUUID } from "node:crypto";
import { updateTag } from "next/cache";
import { requireAdministrator } from "@/features/authentication/requireAdministrator";
import { createManagedSubcategoryUseCase } from "@/packages/classifieds-api";
import type { CreateSubcategoryInput } from "@tudomacae/categories/validation";

export async function createSubcategory(params: CreateSubcategoryInput) {
  await requireAdministrator();

  try {
    await createManagedSubcategoryUseCase({ ...params, idempotencyKey: randomUUID() });
    updateTag("categories");
    return { success: true };
  }
  catch (error) {
    console.error("Error creating subcategory:", error);
    return { success: false, error: "Failed to create subcategory" };
  }
}
