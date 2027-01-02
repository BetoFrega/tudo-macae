import { z } from "zod";
import { isEdgeRequestId } from "@tudomacae/www-origin-routing/contract";

export const isClassifiedsRequestId = (value: string) => /^[a-f\d-]{36}$/i.test(value) || isEdgeRequestId(value);

export const classifiedsReadOperations = [
  "categories.catalog", "categories.list", "subcategories.list", "subcategories.resolve",
  "profiles.public", "profiles.owned", "profiles.mine", "profiles.trashed", "profiles.forOwner", "profiles.all", "profiles.private", "profiles.area",
  "profiles.admin.list", "profiles.admin.get", "profiles.admin.duplicates",
  "business.read", "business.list", "business.sitemap", "business.preview", "business.areas", "business.claimableByName", "business.assessOwned", "business.referralProgress", "business.referralPartners", "profiles.identity.preview", "offerings.public", "offerings.management", "offerings.available", "claims.own", "claims.contestable", "claims.pending", "claims.photo", "claims.whatsapp", "claims.whatsapp.offered",
  "favorites.status", "favorites.mine", "offerNotices.quote", "offersConsent.mine", "businessTypeRequests.pending", "moderation.history", "reports.open", "reports.count", "reports.photos", "reports.withheld",
  "ads.read", "ads.page", "ads.sitemap", "ads.owned", "ads.all", "ads.forOwner", "ads.forProfile", "publications.read", "publications.mine",
] as const;
export const classifiedsWriteOperations = [
  "categories.create", "categories.update", "categories.delete", "categories.seed",
  "subcategories.create", "subcategories.update", "subcategories.delete",
  "profiles.create", "profiles.update", "profiles.classify", "profiles.admin.create", "profiles.admin.update", "profiles.admin.delete",
  "profiles.identity.delete", "profiles.trash", "profiles.restore", "offerings.save", "offerings.visibility", "offerings.enablement", "claims.submit", "claims.review", "claims.whatsapp.start", "invitations.unsubscribe",
  "favorites.add", "favorites.remove", "offerNotices.send", "offersConsent.change", "offersConsent.revoke", "businessTypeRequests.request", "businessTypeRequests.close", "businessTypeRequests.decide",
  "moderation.hide", "moderation.restore", "moderation.keep", "moderation.clearPhotos", "moderation.requestReview",
  "reports.submitAnonymous", "reports.submitIdentified", "reports.close", "reports.restorePhotos",
  "ads.create", "ads.update", "ads.status", "ads.delete", "publications.save", "publications.profile", "publications.photos", "publications.publish", "publications.delete",
] as const;
export type ClassifiedsReadOperation = typeof classifiedsReadOperations[number];
export type ClassifiedsWriteOperation = typeof classifiedsWriteOperations[number];
export const classifiedsReadInput = z.strictObject({ operation: z.enum(classifiedsReadOperations), input: z.json().default(null) });
export const classifiedsWriteInput = z.strictObject({ operation: z.enum(classifiedsWriteOperations), input: z.json().default(null) });
export const classifiedsClaimSubmitInput = z.strictObject({ operation: z.literal("claims.submit"), input: z.json() });
export const classifiedsErrorSchema = z.object({
  name: z.enum(["OfferingCatalogError", "BusinessClaimError", "CategoryManagementError", "AdvertiserProfileAdministrationError", "AdvertiserProfileAccessError", "AdvertiserProfileRevisionConflict", "AdvertiserProfileCreationPayloadConflict", "AdvertiserIdentityTypeConflict", "IdempotencyConflict", "PersistenceConflict", "PersistenceLimit", "ValidationError", "PublicationRequirementError", "PhotoError", "AdOperationError", "ModerationError"]),
  code: z.string().optional(), details: z.record(z.string(), z.json()).default({}),
});

export class ClassifiedsRequestError extends Error {
  constructor(readonly code: "unavailable" | "incompatible" | "forbidden", readonly requestId: string, readonly serverReportedFailure = false) {
    super(code === "forbidden" ? "Operação não autorizada." : "Não foi possível concluir a operação de Classificados.");
  }
}

/**
 * What the web records about a failed Classifieds call. When `alreadyLogged`, the API Worker recorded the failure and
 * the web must not record it again. `correlationId` finds the failure in the logs: the failed request's own ID, the given
 * one, or a new one that the caller must log.
 */
export function classifiedsFailureReport(error: unknown, correlationId?: string) {
  const failure = error instanceof ClassifiedsRequestError ? error : undefined;
  return {
    alreadyLogged: failure?.serverReportedFailure ?? false,
    cause: failure?.code ?? "unexpected",
    correlationId: failure?.requestId ?? correlationId ?? crypto.randomUUID(),
  };
}
