"use server";

import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import type { AdvertiserProfileData } from "@tudomacae/advertiser-identity/model";
import { getTrashedAdvertiserProfilesUseCase, getUserAdvertiserProfilesUseCase } from "@/packages/classifieds-api";

export async function getUserAdvertiserProfiles(): Promise<
  AdvertiserProfileData[]
> {
  const user = await getCurrentUser();
  if (!user) {
    return [];
  }

  try {
    return await getUserAdvertiserProfilesUseCase(user.uid);
  }
  catch (error) {
    console.error("Error fetching/creating advertiser profiles:", error);
    return [];
  }
}

/** The account's profiles in the trash; an empty list when signed out or when the read fails. */
export async function getTrashedAdvertiserProfiles(): Promise<AdvertiserProfileData[]> {
  if (!(await getCurrentUser())) return [];
  try {
    return await getTrashedAdvertiserProfilesUseCase();
  }
  catch (error) {
    console.error("Error fetching trashed advertiser profiles:", error);
    return [];
  }
}
