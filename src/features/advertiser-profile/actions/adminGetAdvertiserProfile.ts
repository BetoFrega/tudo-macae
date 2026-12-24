"use server";

import { requireAdministrator } from "@/features/authentication/requireAdministrator";
import type { AdvertiserProfileData } from "@tudomacae/advertiser-identity/model";
import { getAdvertiserProfileUseCase } from "@/packages/classifieds-api";

export async function adminGetAdvertiserProfile(
  profileId: string,
): Promise<AdvertiserProfileData | null> {
  await requireAdministrator();

  try {
    return await getAdvertiserProfileUseCase({ id: profileId });
  }
  catch (error) {
    console.error("Error fetching advertiser profile:", error);
    return null;
  }
}
