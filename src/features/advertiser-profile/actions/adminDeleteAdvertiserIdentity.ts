"use server";

import { revalidatePath, updateTag } from "next/cache";
import { requireAdministrator } from "@/features/authentication/requireAdministrator";
import { deleteAdvertiserIdentityUseCase, previewAdvertiserIdentityDeletionUseCase } from "@/packages/classifieds-api";
import { deleteAdvertiserIdentitySchema } from "@tudomacae/advertiser-identity/identityDeletion";
import { invalidateActivityAreaAdvertisers } from "./invalidateActivityAreaAdvertisers";
import { AdvertiserProfileAdministrationError } from "@tudomacae/advertiser-identity/administration";
import { operationalContext } from "@/lib/operationalContext";

export async function previewAdminAdvertiserIdentityDeletion(id: string) {
  const user = await requireAdministrator();
  return previewAdvertiserIdentityDeletionUseCase({ id, actorId: user.uid, channel: "administration" });
}

export async function adminDeleteAdvertiserIdentity(input: unknown) {
  const user = await requireAdministrator();
  const value = deleteAdvertiserIdentitySchema.parse(input);
  const correlationId = crypto.randomUUID();
  let result;
  try {
    result = await deleteAdvertiserIdentityUseCase({ ...value, actorId: user.uid, channel: "administration", correlationId });
  }
  catch (error) {
    if (error instanceof AdvertiserProfileAdministrationError) return { success: false as const, error: error.message };
    console.error(JSON.stringify({ event: "advertiser_identity_deletion", ...operationalContext(), outcome: "failed", cause: "unexpected", correlationId }));
    return { success: false as const, error: "Não foi possível excluir o perfil. Tente novamente." };
  }
  invalidateActivityAreaAdvertisers(result.effects.previousActivityAreas);
  for (const tag of result.cacheTags) updateTag(tag);
  revalidatePath("/admin/perfis");
  revalidatePath("/minha-conta/perfis");
  revalidatePath("/minha-conta/anuncios");
  return { success: true as const };
}
