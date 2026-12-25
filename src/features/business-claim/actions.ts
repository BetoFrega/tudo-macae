"use server";

import { revalidatePath } from "next/cache";
import { BusinessClaimError } from "@tudomacae/advertiser-identity/businessClaim";
import type { BusinessClaimFormState, BusinessClaimReviewState, WhatsappClaimStart } from "./formState";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { businessClaimPhotoVisible } from "@/integrations/advertiser-identity/businessClaimVisibility";
import { businessClaims } from "@/packages/classifieds-api/businessClaims";

const unavailable = "Não foi possível enviar agora. Tente novamente em alguns minutos.";

function text(form: FormData, name: string) {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

/** Empty file inputs arrive as a nameless, empty File; the domain checks type and size of the rest. */
async function photos(form: FormData) {
  const files = form.getAll("photos").filter((value): value is File => typeof value !== "string" && value.size > 0);
  return Promise.all(files.map(async file => Buffer.from(await file.arrayBuffer()).toString("base64")));
}

type ClaimFailure = Extract<BusinessClaimFormState, { status: "error" }>;

function failure(error: unknown): ClaimFailure {
  if (error instanceof BusinessClaimError) return { status: "error", message: error.message, fieldErrors: error.fieldErrors };
  return { status: "error", message: unavailable, fieldErrors: {} };
}

/** The account comes from the session; the Worker records its verified e-mail with the claim. */
export async function submitBusinessClaim(businessId: string, _previous: BusinessClaimFormState, form: FormData): Promise<BusinessClaimFormState> {
  const user = await getCurrentUser();
  if (!user) return { status: "error", message: "Entre na sua conta para pedir esta página.", fieldErrors: {} };
  if (user.uid !== text(form, "accountId")) return { status: "error", message: "Outra conta entrou neste navegador. Recarregue a página para enviar o pedido por ela.", fieldErrors: {} };
  const withPhotos = text(form, "proof") === "photos";
  if (withPhotos && !await businessClaimPhotoVisible()) return { status: "error", message: unavailable, fieldErrors: {} };
  try {
    await businessClaims.submit({
      businessId, operationId: text(form, "operationId"),
      responsibleName: text(form, "responsibleName"), note: text(form, "note"),
      ...(withPhotos ? { photos: await photos(form) } : { cnpj: text(form, "cnpj") }),
    });
  }
  catch (error) {
    return failure(error);
  }
  revalidatePath("/negocio/[id]/[slug]/reivindicar", "page");
  return { status: "submitted" };
}

/** A page that stopped accepting requests answers with its current state, so the screen drops what no longer works. */
async function startOrRead(businessId: string) {
  try {
    return await businessClaims.startWhatsapp(businessId);
  }
  catch (error) {
    if (error instanceof BusinessClaimError && (error.outcome === "not_claimable" || error.outcome === "owner")) return businessClaims.readWhatsapp(businessId);
    throw error;
  }
}

/** Opens the request that a message from the page's WhatsApp confirms; an open one is kept. `accountId` is the account the page was rendered for. */
export async function startWhatsappClaim(businessId: string, accountId: string): Promise<WhatsappClaimStart> {
  if ((await getCurrentUser())?.uid !== accountId) return { status: "other_session" };
  try {
    return { status: "answered", claim: await startOrRead(businessId) };
  }
  catch (error) {
    return { status: "error", message: error instanceof BusinessClaimError ? error.message : "Não foi possível começar agora. Tente novamente em alguns minutos." };
  }
}

/** Only administrators review; the Worker rechecks the role and the claim's revision. */
export async function reviewBusinessClaim(_previous: BusinessClaimReviewState, form: FormData): Promise<BusinessClaimReviewState> {
  const user = await getCurrentUser();
  if (!user?.isAdmin) return { status: "error", message: "Você não pode fazer esta operação.", fieldErrors: {} };
  const outcome = text(form, "outcome");
  try {
    await businessClaims.review({
      businessId: text(form, "businessId"), claimId: text(form, "claimId"),
      expectedRevision: Number(text(form, "expectedRevision")), operationId: text(form, "operationId"),
      outcome, verification: text(form, "verification") || undefined, reason: text(form, "reason") || undefined,
    });
  }
  catch (error) {
    return failure(error);
  }
  // The menu count and the panel read the same queue.
  revalidatePath("/admin", "layout");
  revalidatePath("/negocio/[id]/[slug]", "page");
  return { status: "reviewed", outcome: outcome === "approved" ? "approved" : "rejected" };
}
