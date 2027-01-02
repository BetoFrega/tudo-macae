"use server";

import { updateTag } from "next/cache";
import { requireAdministrator } from "@/features/authentication/requireAdministrator";
import { seedCategoriesUseCase } from "@/packages/classifieds-api";

export async function seedCategories() {
  await requireAdministrator();

  await seedCategoriesUseCase();
  updateTag("categories");
}

/** Creates the initial categories that are missing, and changes no field an administrator set. */
export async function completeCategories() {
  await requireAdministrator();

  await seedCategoriesUseCase("onlyMissing");
  updateTag("categories");
}
