import { getIP } from "better-auth/api";
import type { MailDelivery } from "./afterResponse";
import { businessClaimContestsReleased, businessClaimPhotosReleased } from "./businessClaimRelease";
import { releasedWhatsappReceiver } from "./whatsappWebhook";
import { businessPointsStoreReleased, businessReferralProgramReleased } from "./businessReferralRelease";
import { reportLimits } from "@tudomacae/advertiser-identity/contentReport";
import { contentReportsReleased } from "./contentReportsRelease";
import { authenticationRateLimitStorage } from "./db/rateLimits";
import type { AutomaticBusinessTypes } from "./classifiedsBusinessTypeRequests";
import { flagReleasedOrClosed } from "./flagRelease";
import type { PurgeCachedPhotos } from "./classifiedsModeration";
import { contentModerationReleased } from "./contentModerationRelease";
import { createR2BusinessClaimPhotoStore } from "./storage/businessClaimPhotos";
import { OfferingCatalogError, type CatalogFlagDecision } from "@tudomacae/advertiser-identity/offeringCatalog";
import { BusinessCatalogCursorError } from "@tudomacae/advertiser-identity/business";
import { BusinessClaimError } from "@tudomacae/advertiser-identity/businessClaim";
import { ModerationError } from "@tudomacae/advertiser-identity/moderation";
import { AdOperationError } from "@tudomacae/ads/operationError";
import { z } from "zod";
import { PhotoError } from "@tudomacae/classifieds-photos";
import { PublicationRequirementError } from "@tudomacae/ads/publicationEligibility";
import type { ClassifiedsPhotos } from "./classifiedsPhotoHttp";
import { TRPCError } from "@trpc/server";
import { CategoryManagementError } from "@tudomacae/categories/categoryManagement";
import { AdvertiserProfileAdministrationError } from "@tudomacae/advertiser-identity/administration";
import { AdvertiserIdentityTypeConflict, AdvertiserProfileAccessError, AdvertiserProfileRevisionConflict, AdvertiserProfileCreationPayloadConflict } from "@tudomacae/advertiser-identity/advertiserProfiles";
import { IdempotencyConflict, PersistenceConflict, PersistenceLimit } from "@tudomacae/classifieds-persistence";
import { classifiedsErrorSchema } from "@tudomacae/classifieds-client/protocol";
import { createClassifiedsCapabilities, type ClassifiedsActor, type ClassifiedsChannel } from "./classifiedsCapabilities";
import type { OfferEvent } from "./offerEvents";
import type { BusinessClaimMail } from "./businessClaimMail";
import { purgingCanonicalAnswers } from "./classifiedsCanonical";
import { publishingSearchChanges, type SiteSearchChangeQueue } from "./siteSearchChanges";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import { createRoleChangeHistory } from "./db/roles";
import { readAccountNames, readAdministratorEmails, readContactableAccounts, readIdentityAccount } from "./db/identityAccounts";
import { StoredClassifiedsDataError } from "./db/classifiedsSupport";
import { persistenceFor } from "./db/testFixtures";
import { validationDiagnostic } from "@tudomacae/classifieds-client/validationDiagnostic";
import { eventOrigin } from "./eventOrigin";
import { admitsHumanChallenge, type HumanChallengeUnavailable, type HumanChallengeVerifier } from "./humanChallenge";

type ClassifiedsErrorShape = z.infer<typeof classifiedsErrorSchema>;

function catalogError(error: unknown) {
  if (error instanceof OfferingCatalogError) return { name: "OfferingCatalogError", code: error.outcome, details: { fieldErrors: error.fieldErrors } };
  if (error instanceof BusinessClaimError) return { name: "BusinessClaimError", code: error.outcome, details: { fieldErrors: error.fieldErrors } };
  if (error instanceof PublicationRequirementError) return { name: error.name, code: error.requirement, details: { missing: error.missing } };
  if (error instanceof AdOperationError) return { name: error.name, code: error.code, details: {} };
  if (error instanceof ModerationError) return { name: error.name, code: error.code, details: {} };
  if (error instanceof PhotoError) return { name: error.name, code: error.code, details: {} };
  return undefined;
}

function profileError(error: unknown) {
  if (error instanceof CategoryManagementError || error instanceof AdvertiserProfileAdministrationError) return { name: error.name, code: error.code, details: error instanceof AdvertiserProfileAdministrationError ? error.details : {} };
  if (error instanceof AdvertiserProfileAccessError) return { name: error.name, code: error.reason, details: {} };
  if (error instanceof AdvertiserProfileRevisionConflict) return { name: error.name, details: { currentRevision: error.currentRevision } };
  if (error instanceof AdvertiserProfileCreationPayloadConflict) return { name: error.name, details: { profileId: error.profileId } };
  if (error instanceof AdvertiserIdentityTypeConflict) return { name: error.name, code: error.reason, details: {} };
  return undefined;
}

function persistenceOrValidationError(error: unknown) {
  if (error instanceof IdempotencyConflict || error instanceof PersistenceConflict || error instanceof PersistenceLimit) return { name: error.name, details: {} };
  if (error instanceof z.ZodError || error instanceof TypeError || error instanceof RangeError) return { name: "ValidationError", details: { diagnostic: validationDiagnostic(error) } };
  return undefined;
}

export function classifiedsError(error: unknown) {
  return catalogError(error) ?? profileError(error) ?? persistenceOrValidationError(error);
}

function isForbidden({ name, code }: ClassifiedsErrorShape) {
  return (["OfferingCatalogError", "BusinessClaimError"].includes(name) && code === "authorization") || name === "AdvertiserProfileAccessError" || (["AdOperationError", "PhotoError", "ModerationError"].includes(name) && code === "forbidden");
}

const conflictNames = ["AdOperationError", "ModerationError", "IdempotencyConflict", "PersistenceConflict", "AdvertiserProfileRevisionConflict", "AdvertiserProfileCreationPayloadConflict", "AdvertiserIdentityTypeConflict"];

function isConflict({ name, code }: ClassifiedsErrorShape) {
  return (["OfferingCatalogError", "BusinessClaimError"].includes(name) && code === "conflict") || conflictNames.includes(name) || (name === "PhotoError" && ["conflict", "retired"].includes(code ?? ""));
}

function procedureCode(error: ClassifiedsErrorShape) {
  if (isForbidden(error)) return "FORBIDDEN";
  if (["AdOperationError", "ModerationError"].includes(error.name) && error.code === "not-found") return "NOT_FOUND";
  if (error.name === "PhotoError" && error.code === "unavailable") return "INTERNAL_SERVER_ERROR";
  return isConflict(error) ? "CONFLICT" : "BAD_REQUEST";
}

/** Only domain errors carry messages written for people; everything else gets the generic message. */
function hasPublicMessage(cause: unknown): cause is Error {
  return cause instanceof OfferingCatalogError || cause instanceof BusinessClaimError || cause instanceof BusinessCatalogCursorError || cause instanceof CategoryManagementError || cause instanceof AdvertiserProfileAdministrationError || cause instanceof PublicationRequirementError || cause instanceof PhotoError || cause instanceof AdOperationError || cause instanceof ModerationError;
}

export async function classifiedsProcedure<T>(operation: () => Promise<T>) {
  try {
    return await operation();
  }
  catch (cause) {
    const known = classifiedsErrorSchema.safeParse(classifiedsError(cause));
    if (!known.success) throw cause;
    throw new TRPCError({ code: procedureCode(known.data), message: hasPublicMessage(cause)
      ? cause.message
      : "Não foi possível concluir a operação de Classificados.", cause: cause instanceof Error ? cause : undefined });
  }
}
function writeEvent(env: Env, request: Request) {
  return { ...eventOrigin(env), correlationId: request.headers.get("x-request-id") };
}
type CapabilityDependencies = {
  request: Request; env: Env; accounts: D1Database; persistence: ClassifiedsPersistence; database?: D1Database;
  photoUrl?: (path: string) => string; photos?: ClassifiedsPhotos;
  purgeCachedPhotos?: PurgeCachedPhotos | undefined;
  waitUntil?: ((work: Promise<unknown>) => void) | undefined;
  offeringFlag?: (id: string) => Promise<CatalogFlagDecision>;
  recordOfferEvent?: (event: OfferEvent) => void;
  canonicalCache?: Cache;
  searchChanges?: SiteSearchChangeQueue;
  sendMail?: (mail: BusinessClaimMail, delivery?: MailDelivery) => Promise<void>;
  verifyHumanChallenge?: HumanChallengeVerifier | undefined;
  reportHumanChallengeUnavailable?: ((category: HumanChallengeUnavailable, status?: number) => void) | undefined;
};

export async function classifiedsContext(dependencies: Omit<CapabilityDependencies, "persistence"> & {
  persistence?: ClassifiedsPersistence;
  session(): Promise<{ user: { id: string } } | null>;
  channel?: ClassifiedsChannel;
}) {
  const { persistence } = dependencies;
  if (!persistence) throw new TRPCError({ code: "NOT_FOUND" });
  return classifiedsCapabilitiesFor(await classifiedsActor(dependencies), { ...dependencies, persistence });
}

/** The stored key is an HMAC that expires with the window, apart from the report, so it never leads from an anonymous report to its author. One IPv6 connection receives a whole /64, so `getIP` counts it as one network, as sign-in does. */
export async function admitReport({ accounts, env, request }: Pick<CapabilityDependencies, "accounts" | "env" | "request">) {
  const rule = reportLimits.network;
  const subject = `content-report:network:${getIP(request, { advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } } }) ?? "unknown"}`;
  // The storage renews its expiry on every admission; naming the window in the key ends the count with the window.
  const key = `${subject}:${Math.floor(Date.now() / (rule.window * 1000))}`;
  return (await authenticationRateLimitStorage(accounts, env.BETTER_AUTH_SECRET, Date.now).consume(key, rule)).allowed;
}

/** The report form passes the same Turnstile check as sign-up, with an action of its own. */
const humanReporter = ({ env, request, verifyHumanChallenge, reportHumanChallengeUnavailable }: CapabilityDependencies) => (token: string | undefined) => {
  const headers = new Headers({ "x-request-id": request.headers.get("x-request-id") ?? "" });
  if (token) headers.set("x-turnstile-token", token);
  return admitsHumanChallenge("/report-content", headers, env, verifyHumanChallenge, (category, status) => reportHumanChallengeUnavailable?.(category, status));
};

/** A type decided after the response changes the taxonomy and the page, so the search index is rebuilt. */
function automaticBusinessTypes(env: Env, dependencies: CapabilityDependencies, correlationId: string | null): AutomaticBusinessTypes | undefined {
  const { waitUntil, searchChanges } = dependencies;
  // Local and qualification runs have no model bound.
  const ai = (env as { AI?: AutomaticBusinessTypes["ai"] }).AI;
  if (!ai) return undefined;
  return {
    ai, waitUntil,
    released: () => flagReleasedOrClosed(env, "business-type-automatic", correlationId),
    changed: async () => {
      await searchChanges?.sendBatch([{ body: { kind: "all", ...(correlationId ? { correlationId } : {}) } }]);
    },
  };
}

/** Composes Classifieds for an actor the caller already established; `classifiedsContext` derives it from the session. */
export function classifiedsCapabilitiesFor(actor: ClassifiedsActor | undefined, dependencies: CapabilityDependencies) {
  const { request, env } = dependencies;
  const event = writeEvent(env, request);
  return publishingSearchChanges(purgingCanonicalAnswers(createClassifiedsCapabilities({
    persistence: persistenceFor(actor?.email, dependencies.persistence),
    ...(actor ? { actor } : {}),
    correlationId: request.headers.get("x-request-id")!,
    environment: env.WORKERS_ENVIRONMENT, release: env.CF_VERSION_METADATA?.id,
    observeOffering: event => console.info(JSON.stringify({ event: "business_offering_catalog_operation", ...eventOrigin(env), correlationId: request.headers.get("x-request-id"), ...event })),
    photoUrl: dependencies.photoUrl, photos: dependencies.photos, offeringFlag: dependencies.offeringFlag, database: dependencies.database,
    ...(dependencies.recordOfferEvent ? { recordOfferEvent: dependencies.recordOfferEvent } : {}),
    ...(dependencies.sendMail ? { sendMail: dependencies.sendMail, publicOrigin: env.PUBLIC_APP_ORIGIN, administratorEmails: () => readAdministratorEmails(dependencies.accounts) } : {}),
    moderationAccounts: { find: ids => readAccountNames(dependencies.accounts, ids), roleChanges: createRoleChangeHistory(dependencies.accounts) },
    referralProgramReleased: () => businessReferralProgramReleased(env.FLAGS),
    pointsStoreReleased: () => businessPointsStoreReleased(env, request.headers.get("x-request-id")),
    contactableAccounts: ids => readContactableAccounts(dependencies.accounts, ids),
    // Deployments without BUSINESS_CLAIM_PHOTOS_BUCKET drop the binding, so the declared type overstates its presence.
    ...(env.BUSINESS_CLAIM_PHOTOS as R2Bucket | undefined ? { claimPhotos: createR2BusinessClaimPhotoStore(env.BUSINESS_CLAIM_PHOTOS) } : {}),
    claimPhotosReleased: () => businessClaimPhotosReleased(env.FLAGS),
    claimContestsReleased: () => businessClaimContestsReleased(env.FLAGS),
    whatsappReceiver: () => releasedWhatsappReceiver(env),
    ...(dependencies.purgeCachedPhotos ? { purgeCachedPhotos: dependencies.purgeCachedPhotos } : {}),
    ...(dependencies.waitUntil ? { waitUntil: dependencies.waitUntil } : {}),
    moderationReleased: () => contentModerationReleased(env, request.headers.get("x-request-id")),
    reportsReleased: () => contentReportsReleased(env, request.headers.get("x-request-id")),
    admitReport: () => admitReport(dependencies),
    humanReporter: humanReporter(dependencies),
    automaticTypes: automaticBusinessTypes(env, dependencies, request.headers.get("x-request-id")),
  }), request, dependencies.canonicalCache, (operation, count) => console.error(JSON.stringify({ event: "classifieds_canonical_purge", ...event, operation, outcome: "failed", count }))),
  dependencies.searchChanges, request.headers.get("x-request-id") ?? undefined, (operation, count, error) => console.error(JSON.stringify({ event: "site_search_change_publish", ...event, operation, outcome: "failed", count, errorName: error instanceof Error ? error.name : "unknown" })));
}

type ActorDependencies = {
  accounts: D1Database;
  session(): Promise<{ user: { id: string } } | null>;
  channel?: ClassifiedsChannel;
};

/** The actor is the session's account; no request header may name another, because that would substitute for the session. */
export async function classifiedsActor(dependencies: ActorDependencies) {
  const uid = (await dependencies.session())?.user.id;
  const account = uid
    ? await readIdentityAccount(dependencies.accounts, uid).catch((cause: unknown) => {
        if (cause instanceof z.ZodError) throw new StoredClassifiedsDataError(cause);
        throw cause;
      })
    : null;
  if (uid && (!account || account.disabled)) throw new TRPCError({ code: "FORBIDDEN" });
  return account
    ? { uid: account.uid, admin: account.claims.admin === true, editor: account.claims.editor === true, email: account.email, emailVerified: account.emailVerified,
        channel: dependencies.channel ?? "administration" }
    : undefined;
}
