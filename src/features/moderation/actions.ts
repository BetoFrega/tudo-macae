"use server";

import { revalidatePath, updateTag } from "next/cache";
import { forbidden, unauthorized } from "next/navigation";
import type { ZodType } from "zod";
import { adListingTags } from "@tudomacae/ads";
import { identityDeletionCacheTag } from "@tudomacae/advertiser-identity/identityDeletion";
import { ModerationError, moderationDecisionSchema, moderationHideSchema, moderationReviewSchema, moderationTargetSchema, type ModerationResult } from "@tudomacae/advertiser-identity/moderation";
import { ClassifiedsRequestError } from "@tudomacae/classifieds-client/protocol";
import type { ModerationOutcome } from "./moderationOutcome";
import { invalidateActivityAreaAdvertisers } from "@/features/advertiser-profile/actions/invalidateActivityAreaAdvertisers";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { operationalContext } from "@/lib/operationalContext";
import { moderation } from "@/packages/classifieds-api/moderation";

type ModerationDecision = "hide" | "restore" | "keep";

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

/** Someone decided first, so this reason was neither kept nor sent. */
const alreadyDecided: Record<string, string> = {
  hide: "Este conteúdo já estava oculto. O motivo que você escreveu não foi registrado.",
  restore: "Este conteúdo já estava liberado. O motivo que você escreveu não foi registrado.",
};

const outcomeOf = (operation: string, changed: boolean): ModerationOutcome => changed ? { success: true } : { success: false, error: alreadyDecided[operation] ?? "Nada mudou. Atualize a página." };

async function guarded(operation: string, execute: () => Promise<ModerationOutcome>): Promise<ModerationOutcome> {
  try {
    return await execute();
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

const run = (operation: string, execute: () => Promise<ModerationResult>) => guarded(operation, async () => {
  const result = await execute();
  if (operation === "hide" || operation === "restore") refreshPublicPages(result);
  revalidatePath(result.kind === "ad" ? "/minha-conta/anuncios" : "/minha-conta/perfis");
  revalidatePath(result.kind === "ad" ? "/admin/anuncios" : "/admin/perfis");
  return outcomeOf(operation, result.changed);
});

function decider<Input>(decision: ModerationDecision, schema: ZodType<Input>, execute: (value: Input) => Promise<ModerationResult>) {
  return async (input: unknown): Promise<ModerationOutcome> => {
    const value = schema.safeParse(input);
    return value.success ? run(decision, () => execute(value.data)) : { success: false, error: value.error.issues[0]!.message };
  };
}
const decisions = {
  hide: decider("hide", moderationHideSchema, value => moderation.hide(value)),
  restore: decider("restore", moderationDecisionSchema, value => moderation.restore(value)),
  keep: decider("keep", moderationDecisionSchema, value => moderation.keep(value)),
};

export async function moderate(decision: ModerationDecision, input: unknown): Promise<ModerationOutcome> {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!user.isAdmin) return forbidden();
  if (!Object.hasOwn(decisions, decision)) return { success: false, error: "Decisão inválida." };
  return decisions[decision](input);
}

const stillCached: ModerationOutcome = { success: false, error: "Não foi possível limpar todas as fotos. Tente de novo em alguns minutos." };

/** Tries again to remove from the image CDN the photos a hide left cached. */
export async function clearHiddenPhotos(input: unknown): Promise<ModerationOutcome> {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!user.isAdmin) return forbidden();
  const value = moderationTargetSchema.safeParse(input);
  if (!value.success) return stillCached;
  return guarded("clear_photos", async () => (await moderation.clearPhotos(value.data)).cleared ? { success: true } : stillCached);
}

export async function requestModerationReview(input: unknown): Promise<ModerationOutcome> {
  if (!(await getCurrentUser())) return unauthorized();
  const value = moderationReviewSchema.safeParse(input);
  if (!value.success) return { success: false, error: value.error.issues[0]!.message };
  return run("request_review", () => moderation.requestReview(value.data));
}
