"use server";

import { revalidatePath, updateTag } from "next/cache";
import { unauthorized } from "next/navigation";
import { identityDeletionCacheTag } from "@tudomacae/advertiser-identity/identityDeletion";
import type { IdentityTrashResult } from "@tudomacae/advertiser-identity/identityTrash";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { invalidateActivityAreaAdvertisers } from "./invalidateActivityAreaAdvertisers";
import { AdvertiserProfileAccessError, restoreAdvertiserIdentityUseCase, trashAdvertiserIdentityUseCase } from "@/packages/classifieds-api";

type TrashOutcome = { success: true; purgeAt: number | null } | { success: false; error: string };

/** Trash and restore change the profile and every ad of it, so the same pages a deletion touches are refreshed. */
function refresh(result: IdentityTrashResult) {
  for (const tag of ["ads", identityDeletionCacheTag, `advertiser-profile-${result.profileId}`, `ads-by-profile-${result.profileId}`, ...result.ads.map(id => `ad-${id}`)]) updateTag(tag);
  invalidateActivityAreaAdvertisers(result.activityAreas);
  revalidatePath("/minha-conta/perfis");
  revalidatePath("/minha-conta/anuncios");
}

async function run(operation: (input: { id: string }) => Promise<IdentityTrashResult>, id: string, failure: string): Promise<TrashOutcome> {
  if (!(await getCurrentUser())) return unauthorized();
  try {
    const result = await operation({ id });
    refresh(result);
    return { success: true, purgeAt: result.purgeAt };
  }
  catch (error) {
    if (error instanceof AdvertiserProfileAccessError) return { success: false, error: "Perfil não encontrado. Atualize a página." };
    console.error(JSON.stringify({ event: "advertiser_identity_trash", outcome: "failed", cause: "unexpected", correlationId: crypto.randomUUID() }));
    return { success: false, error: failure };
  }
}

export async function trashAdvertiserProfile(id: string) {
  return run(trashAdvertiserIdentityUseCase, id, "Não foi possível apagar o perfil. Tente novamente.");
}

export async function restoreAdvertiserProfile(id: string) {
  return run(restoreAdvertiserIdentityUseCase, id, "Não foi possível restaurar o perfil. Tente novamente.");
}
