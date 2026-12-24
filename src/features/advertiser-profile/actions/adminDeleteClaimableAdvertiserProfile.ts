"use server";

import { revalidatePath, updateTag } from "next/cache";
import { requireAdministrator } from "@/features/authentication/requireAdministrator";
import {
  deleteAdvertiserProfileAdministrationUseCase,
} from "@/packages/classifieds-api";
import { invalidateActivityAreaAdvertisers } from "./invalidateActivityAreaAdvertisers";

export async function adminDeleteClaimableAdvertiserProfile(
  profileId: string,
  expectedRevision: number,
  idempotencyKey: string,
) {
  const user = await requireAdministrator();

  let result;
  try {
    result = await deleteAdvertiserProfileAdministrationUseCase({
      id: profileId,
      expectedRevision,
      idempotencyKey,
      actorId: user.uid,
      channel: "administration",
    });
  }
  catch (error) {
    throw error;
  }
  invalidateActivityAreaAdvertisers(result.effects.previousActivityAreas);
  revalidatePath("/admin/perfis");
  updateTag(`advertiser-profile-${profileId}`);
  return { success: true as const };
}
