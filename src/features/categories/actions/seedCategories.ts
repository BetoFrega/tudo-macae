"use server";

import { updateTag } from "next/cache";
import { requireAdministrator } from "@/features/authentication/requireAdministrator";
import { seedCategoriesUseCase } from "@/packages/classifieds-api";

export async function seedCategories() {
  await requireAdministrator();

  await seedCategoriesUseCase();
  updateTag("categories");
}
