"use server";

import { randomUUID } from "node:crypto";
import { updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdministrator } from "@/features/authentication/requireAdministrator";
import { createManagedCategoryUseCase } from "@/packages/classifieds-api";
import type { CreateCategoryInput } from "@tudomacae/categories/validation";

export async function createCategory(params: CreateCategoryInput): Promise<{
  success: boolean;
  error?: string;
}> {
  await requireAdministrator();

  try {
    await createManagedCategoryUseCase({
      ...params,
      ...(params.icon ? { icon: params.icon } : { icon: undefined }),
      idempotencyKey: randomUUID(),
    });
    updateTag("categories");
  }
  catch (error) {
    console.error("Error creating category:", error);
    return { success: false, error: "Failed to create category" };
  }
  redirect("/admin/categorias");
}
