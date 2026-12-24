"use server";

import { requireAdministrator } from "@/features/authentication/requireAdministrator";
import type { AdvertiserProfileData } from "@tudomacae/advertiser-identity/model";
import { getAllAdvertiserProfilesUseCase } from "@/packages/classifieds-api";

export async function getAllAdvertiserProfiles(): Promise<AdvertiserProfileData[]> {
  await requireAdministrator();

  return await getAllAdvertiserProfilesUseCase();
}
