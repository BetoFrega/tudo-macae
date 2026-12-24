"use server";

import { requireAdministrator } from "@/features/authentication/requireAdministrator";
import type { AdData } from "@tudomacae/ads/types";
import { listAllAdsUseCase } from "../../../integrations/ads/use-cases/listAllAdsUseCase";

/**
 * Server action to list all ads for admin users.
 * Returns all ads including paused ones.
 */
export async function listAllAds(): Promise<AdData[]> {
  await requireAdministrator();

  return await listAllAdsUseCase();
}
