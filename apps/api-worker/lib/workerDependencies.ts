import type { MailDelivery } from "./afterResponse";
import type { createAuthenticationDiagnostics, AuthenticationDiagnosticEvent } from "@tudomacae/authentication/diagnostics";
import type { ClassifiedsPhotos } from "./classifiedsPhotoHttp";
import type { createCachedPhotoPurge } from "./classifiedsPhotoPurge";
import type { CatalogFlagDecision } from "@tudomacae/advertiser-identity/offeringCatalog";
import type { HumanChallengeUnavailable, HumanChallengeVerifier } from "./humanChallenge";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import type { EditorialMediaService } from "./mediaHttp";
import type { EditorialImagePurge } from "@tudomacae/public-image-delivery/editorialPurge";
import type { OfferEvent } from "./offerEvents";
import type { createSupplySnapshotExport } from "@tudomacae/advertiser-identity/supplySnapshot";
import type { SiteSearchChangeQueue, SiteSearchIndexWriter } from "./siteSearchChanges";
import type { createBusinessInvitations } from "@tudomacae/advertiser-identity/businessInvitation";
import type { createAdministratorDigest } from "@tudomacae/advertiser-identity/administratorDigest";
import type { createBusinessClaimReminders } from "@tudomacae/advertiser-identity/businessClaim";
import type { D1RequestUsage } from "./d1RequestUsage";

export type AuthenticationMail = {
  to: string;
  from: string;
  subject: string;
  text: string;
  html: string;
};
export type WorkerDependencies = {
  diagnostics?: ReturnType<typeof createAuthenticationDiagnostics>;
  writeDiagnostic?: (event: AuthenticationDiagnosticEvent) => void;
  sampleDiagnosticSuccess?: () => boolean;
  /** Set only by the `WebRenderer` entrypoint: a service binding already proves the caller is the web Worker. */
  boundRenderer?: boolean;
  /** Absent closes Classifieds procedures; the composition root reads CLASSIFIEDS_DB. */
  classifiedsPersistence?: (env: Env) => ClassifiedsPersistence;
  /** The CLASSIFIEDS_DB behind `classifiedsPersistence`, for its tables outside the generic records; absent makes favorites unavailable. */
  classifiedsDatabase?: (env: Env) => D1Database;
  classifiedsPhotos?: (env: Env, context?: { requestId?: string; sweepOperationId?: string }) => ClassifiedsPhotos;
  /** Clears the image CDN when content is hidden; absent, a cached photo of it keeps opening by its address. */
  classifiedsCachedPhotoPurge?: (env: Env) => ReturnType<typeof createCachedPhotoPurge>;
  /** The invocation's `waitUntil`; absent, work that may end after the response is awaited. */
  waitUntil?: (work: Promise<unknown>) => void;
  classifiedsOfferingFlag?: (env: Env) => (id: string) => Promise<CatalogFlagDecision>;
  classifiedsPhotoUrl?: (path: string) => string;
  /** Records committed Classifieds supply; absent, each request composes PostHog delivery from the Worker's own token. */
  offerEvents?: (env: Env) => (event: OfferEvent) => void;
  /** Absent while the Worker has no PDM_EXPORTS bucket; the daily supply snapshot then never runs. */
  classifiedsSupplySnapshot?: (env: Env) => ReturnType<typeof createSupplySnapshotExport> | undefined;
  /** The site search index writer; absent where the deployment does not bind it. */
  siteSearchIndex?: (env: Env) => SiteSearchIndexWriter | undefined;
  /** Receives the search pages each committed Classifieds write may change; absent, writes leave the index untouched. */
  siteSearchChanges?: (env: Env) => SiteSearchChangeQueue | undefined;
  /** Absent never sends Business invitations; present, they still wait for the `business-invitation-email` flag. */
  classifiedsBusinessInvitations?: (env: Env) => ReturnType<typeof createBusinessInvitations>;
  /** The daily e-mail to administrators; absent never sends it. */
  administratorDigest?: (env: Env) => ReturnType<typeof createAdministratorDigest>;
  /** Absent never reminds administrators of undecided Business requests; `now` dates the ages the message shows. */
  classifiedsBusinessClaimReminders?: (env: Env, now: number) => ReturnType<typeof createBusinessClaimReminders>;
  /** Absent while the Worker has no EDITORIAL_DB; Media routes then answer 404. */
  editorialMedia?: (env: Env) => EditorialMediaService | undefined;
  /** Purges retired editorial images; absent keeps them pending, so Blog saves that retire Media stay `unconfirmed`. */
  editorialImagePurge?: (env: Env) => EditorialImagePurge;
  /** The accounts database the hourly production-journey expiry reads; absent leaves journey accounts and seeded Businesses in place. */
  journeyAccounts?: (env: Env) => D1Database;
  /** Deletes expired sessions and codes; absent leaves them in AUTHENTICATION_DB. */
  expireAuthentication?: (env: Env, now: number) => Promise<void>;
  /** The invocation's persistence batches; present, each request that reached D1 logs one usage event. Compose it per invocation. */
  d1Usage?: D1RequestUsage;
  /** Names the operation of a multiplexed procedure (`classifiedsRead`, `mediaWrite`…) once its input is valid. */
  reportOperation?: (operation: string) => void;
  reportClassifiedsFailure?: (error: unknown, operation?: string) => void;
  /** Names the multiplexed Media operation, and its ingestion intent when known, of an internal failure. */
  reportMediaFailure?: (operation?: string, operationId?: string) => void;
  /** Names the multiplexed Blog operation of an internal failure, and the caller's mutation correlation when it sent one. */
  reportBlogFailure?: (operation?: string, correlationId?: string) => void;
  /** Names the stage of a public editorial image read that failed. */
  reportEditorialImageFailure?: (stage: string) => void;
  /** Reaches Meta's API to answer a person on WhatsApp; absent uses the Worker's own fetch. */
  whatsappRequest?: typeof fetch;
  sendMail?: (mail: AuthenticationMail, env: Env, delivery?: MailDelivery) => Promise<void>;
  /** Absent refuses challenged authentication while Turnstile is enforced. */
  verifyHumanChallenge?: HumanChallengeVerifier;
  reportHumanChallengeUnavailable?: (category: HumanChallengeUnavailable, status?: number) => void;
};
