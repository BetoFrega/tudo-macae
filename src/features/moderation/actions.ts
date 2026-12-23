"use server";

import { revalidatePath, updateTag } from "next/cache";
import { forbidden, unauthorized } from "next/navigation";
import { adListingTags } from "@tudomacae/ads";
import { identityDeletionCacheTag } from "@tudomacae/advertiser-identity/identityDeletion";
import { ModerationError, moderationDecisionSchema, moderationReviewSchema, type ModerationResult } from "@tudomacae/advertiser-identity/moderation";
import { ClassifiedsRequestError } from "@tudomacae/classifieds-client/protocol";
import type { ModerationOutcome } from "./moderationOutcome";
import { invalidateActivityAreaAdvertisers } from "@/features/advertiser-profile/actions/invalidateActivityAreaAdvertisers";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { operationalContext } from "@/lib/operationalContext";
import { moderation } from "@/packages/classifieds-api/moderation";

/** A Negócio leaves or returns with its ads, so every public listing of either is refreshed. */
function refreshPublicPages(result: ModerationResult) {
  const tags = ["ads", ...result.ads.map(id => `ad-${id}`), ...(result.profileId ? [`ads-by-profile-${result.profileId}`] : [])];
  if (result.kind === "business") tags.push(identityDeletionCacheTag, `advertiser-profile-${result.id}`);
  else tags.push(...adListingTags(...result.areas));
  for (const tag of tags) updateTag(tag);
  if (result.kind === "business") invalidateActivityAreaAdvertisers(result.areas);
  revalidatePath("/");
}

function reportFailure(details: Record<string, unknown>) {
  console.error(JSON.stringify({ event: "content_moderation.failed", ...operationalContext(), route: "server-action:content-moderation", ...details }));
}

async function run(operation: string, execute: () => Promise<ModerationResult>): Promise<ModerationOutcome> {
  try {
    const result = await execute();
    if (operation === "hide" || operation === "restore") refreshPublicPages(result);
    revalidatePath(result.kind === "ad" ? "/minha-conta/anuncios" : "/minha-conta/perfis");
    revalidatePath(result.kind === "ad" ? "/admin/anuncios" : "/admin/perfis");
    return { success: true };
  }
  catch (error) {
    if (error instanceof ModerationError) return { success: false, error: error.message };
    if (error instanceof ClassifiedsRequestError) {
      if (!error.serverReportedFailure) reportFailure({ operation, outcome: "authority_failure", requestId: error.requestId, cause: error.code });
    }
    else reportFailure({ operation, outcome: "unexpected_failure", operationId: crypto.randomUUID(), cause: error instanceof Error ? error.name : "UnknownError" });
    return { success: false, error: "Não foi possível concluir. Tente novamente." };
  }
}

export async function moderate(decision: "hide" | "restore" | "keep", input: unknown): Promise<ModerationOutcome> {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!user.isAdmin) return forbidden();
  const value = moderationDecisionSchema.safeParse(input);
  if (!value.success) return { success: false, error: value.error.issues[0]!.message };
  const operations = { hide: moderation.hide, restore: moderation.restore, keep: moderation.keep };
  if (!Object.hasOwn(operations, decision)) return { success: false, error: "Decisão inválida." };
  return run(decision, () => operations[decision](value.data));
}

export async function requestModerationReview(input: unknown): Promise<ModerationOutcome> {
  if (!(await getCurrentUser())) return unauthorized();
  const value = moderationReviewSchema.safeParse(input);
  if (!value.success) return { success: false, error: value.error.issues[0]!.message };
  return run("request_review", () => moderation.requestReview(value.data));
}
