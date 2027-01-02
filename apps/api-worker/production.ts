import { runAuthenticationMaintenance } from "./lib/authenticationMaintenance";
import { createCloudflareImagePurge } from "@tudomacae/public-image-delivery/cloudflarePurge";
import { createEditorialImagePurge } from "@tudomacae/public-image-delivery/editorialPurge";
import { createHostedPhotoVisibilityVerifier } from "./lib/hostedPhotoVisibility";
import { createHostedClassifiedsPhotos } from "./hostedPhotos";
import { createClassifiedsPersistence } from "./classifieds";
import { createCachedPhotoPurge, createD1PhotoStore, createClassifiedsPhotoPurge } from "./classifiedsPhotos";
import type { WorkerDependencies } from "./lib/workerDependencies";
import type { SiteSearchChangeQueue, SiteSearchIndexWriter } from "./lib/siteSearchChanges";
import { createSiteverify } from "./lib/siteverify";
import { createEditorialPersistence } from "./editorial";
import { createEditorialMedia } from "./lib/editorialMedia";
import type { EditorialMediaService } from "./lib/mediaHttp";
import { createHostedMediaBytes } from "./lib/storage/editorialMediaBytes";
import { createSupplySnapshotExport } from "@tudomacae/advertiser-identity/supplySnapshot";
import { createClassifiedsSupplySnapshotStore } from "./lib/db/classifiedsSupplySnapshot";
import { createR2SupplySnapshotDestination } from "./lib/storage/classifiedsSupplySnapshots";
import { readAccountNames, readAdministratorEmails, readInternalAccountIds } from "./lib/db/identityAccounts";
import { createAdministratorDigest } from "@tudomacae/advertiser-identity/administratorDigest";
import { createClassifiedsAdministratorDigestStore } from "./lib/db/classifiedsAdministratorDigest";
import { administratorDigestMail } from "./lib/administratorDigestMail";
import { createClassifiedsBusinessClaimReminders } from "./lib/classifiedsBusinessClaimReminders";
import { createD1RequestUsage, type D1RequestUsage } from "./lib/d1RequestUsage";
import { eventOrigin } from "./lib/eventOrigin";
import { offeringCatalogFlag } from "./lib/offeringCatalogRelease";
import { createRoleChangeHistory } from "./lib/db/roles";
import type { BusinessClaimMail } from "./lib/businessClaimMail";
import { removeDueReportedPhotos } from "./lib/classifiedsContentReports";
import { createModerationNotifier } from "./lib/classifiedsModeration";

/** Media over the editorial D1 and Hosted Images; absent until the deployment binds EDITORIAL_DB. */
function createProductionEditorialMedia(env: Env, send: typeof fetch, d1Usage: D1RequestUsage): EditorialMediaService | undefined {
  // Deployments without EDITORIAL_D1_ID drop the binding, so the declared type overstates its presence.
  const database = env.EDITORIAL_DB as D1Database | undefined;
  if (!database) return undefined;
  const persistence = createEditorialPersistence({ database, observe: d1Usage.observe });
  const bytes = createHostedMediaBytes({
    images: env.IMAGES.hosted, processing: env.IMAGES, send, persistence, now: Date.now, newId: () => crypto.randomUUID(),
    context: { environment: env.WORKERS_ENVIRONMENT, release: env.CF_VERSION_METADATA?.id ?? "unknown" },
    // The browser sends bytes to the app, which forwards them with the editor's session to `mediaUploadPath`.
    signUpload: async reservation => ({ url: new URL(`/midia/envios/${reservation.id}`, env.PUBLIC_APP_ORIGIN).href, headers: { "content-type": reservation.input.contentType } }),
  });
  return { persistence, bytes, media: createEditorialMedia({ persistence, bytes }) };
}

/**
 * Compose once per invocation: `d1Usage` sums that invocation's persistence batches.
 * `sendOrigin` must reach this Worker without its public host: a Worker cannot fetch its own workers.dev URL.
 */
export function createProductionClassifiedsDependencies(env: Env & { PUBLIC_IMAGE_PURGE_TOKEN?: string }, send: typeof fetch = fetch, sendOrigin: typeof fetch = send): WorkerDependencies {
  const database = env.CLASSIFIEDS_DB;
  const d1Usage = createD1RequestUsage();
  const persistence = () => createClassifiedsPersistence({ database, observe: d1Usage.observe });
  const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
  const imagePurge = () => createCloudflareImagePurge({ fetchPurge: send, token: env.PUBLIC_IMAGE_PURGE_TOKEN, zoneId: env.PUBLIC_IMAGE_PURGE_ZONE_ID });
  return {
    d1Usage,
    reportOperation: d1Usage.nameOperation,
    verifyHumanChallenge: createSiteverify(send),
    journeyAccounts: () => env.AUTHENTICATION_DB,
    expireAuthentication: (_, now) => runAuthenticationMaintenance(env.AUTHENTICATION_DB, env.WORKERS_ENVIRONMENT, now),
    editorialMedia: () => createProductionEditorialMedia(env, send, d1Usage),
    editorialImagePurge: () => createEditorialImagePurge({ send, token: env.PUBLIC_IMAGE_PURGE_TOKEN, zoneId: env.PUBLIC_IMAGE_PURGE_ZONE_ID,
      origins: { editorial: env.PUBLIC_APP_ORIGIN, images: env.PUBLIC_IMAGE_ORIGIN } }),
    classifiedsPersistence: () => persistence(),
    classifiedsOfferingFlag: () => offeringCatalogFlag(env.FLAGS),
    classifiedsDatabase: () => database,
    classifiedsSupplySnapshot: () => {
      // Deployments without PDM_EXPORTS_BUCKET drop the binding, so the declared type overstates its presence.
      const bucket = env.PDM_EXPORTS as R2Bucket | undefined;
      return bucket && createSupplySnapshotExport({ store: createClassifiedsSupplySnapshotStore(persistence(), () => readInternalAccountIds(env.AUTHENTICATION_DB)), destination: createR2SupplySnapshotDestination(bucket) });
    },
    // Deployments without SITE_SEARCH_SERVICE drop both bindings, so the declared types overstate their presence.
    siteSearchIndex: () => env.SEARCH_INDEX as unknown as SiteSearchIndexWriter | undefined,
    siteSearchChanges: () => env.SEARCH_CHANGES as SiteSearchChangeQueue | undefined,
    administratorDigest: () => createAdministratorDigest({
      store: createClassifiedsAdministratorDigestStore(persistence()),
      administratorEmails: () => readAdministratorEmails(env.AUTHENTICATION_DB),
      internalAccounts: () => readInternalAccountIds(env.AUTHENTICATION_DB),
      send: (to, digest) => env.EMAIL.send({ ...administratorDigestMail(to, digest, env.PUBLIC_APP_ORIGIN), from: env.EMAIL_FROM }).then(() => undefined),
    }),
    reportedPhotoRemoval: () => {
      const dependencies = {
        persistence: persistence(), now: Date.now, offeringFlag: offeringCatalogFlag(env.FLAGS),
        correlationId: crypto.randomUUID(), environment: env.WORKERS_ENVIRONMENT, release: env.CF_VERSION_METADATA?.id,
        publicOrigin: env.PUBLIC_APP_ORIGIN, sendMail: (mail: BusinessClaimMail) => env.EMAIL.send({ ...mail, from: env.EMAIL_FROM }).then(() => undefined),
        moderationAccounts: { find: (ids: string[]) => readAccountNames(env.AUTHENTICATION_DB, ids), roleChanges: createRoleChangeHistory(env.AUTHENTICATION_DB) },
        purgeCachedPhotos: createCachedPhotoPurge({ adapter: imagePurge(), classifiedsOrigin: env.API_ORIGIN, wait }),
      };
      return removeDueReportedPhotos({ ...dependencies, notifyOwner: createModerationNotifier(dependencies) });
    },
    classifiedsBusinessClaimReminders: (_, now) => createClassifiedsBusinessClaimReminders({
      persistence: persistence(), now, publicOrigin: env.PUBLIC_APP_ORIGIN,
      administratorEmails: () => readAdministratorEmails(env.AUTHENTICATION_DB),
      sendMail: mail => env.EMAIL.send({ ...mail, from: env.EMAIL_FROM }).then(() => undefined),
      reportFailed: count => console.warn(JSON.stringify({ severity: "WARNING", event: "business_claim_reminder_failed", ...eventOrigin(env), outcome: "failed", count })),
    }),
    classifiedsPhotoUrl: path => `/api/classifieds/photos/public/${encodeURIComponent(path)}`,
    classifiedsCachedPhotoPurge: () => createCachedPhotoPurge({ adapter: imagePurge(), classifiedsOrigin: env.API_ORIGIN, wait }),
    classifiedsPhotos: (_environment, context) => {
      const store = createD1PhotoStore(database, persistence());
      return createHostedClassifiedsPhotos({ database, images: env.IMAGES, send, observeD1: d1Usage.observe,
        context: { environment: env.WORKERS_ENVIRONMENT, release: env.CF_VERSION_METADATA?.id ?? "unknown" },
        purge: createClassifiedsPhotoPurge({ store, classifiedsOrigin: env.API_ORIGIN,
          adapter: imagePurge(), wait,
          verifyVisibility: createHostedPhotoVisibilityVerifier({ send, sendOrigin, classifiedsOrigin: env.API_ORIGIN, imageOrigin: env.PUBLIC_IMAGE_ORIGIN, purgeToken: env.PUBLIC_IMAGE_PURGE_TOKEN, wait,
            context: { environment: env.WORKERS_ENVIRONMENT, release: env.CF_VERSION_METADATA?.id ?? "unknown" } }),
        }),
        observe: (event) => {
          const expected = event.operation === "upload" && ["account_burst", "account_daily", "global_daily", "processing_exhausted"].includes(event.cause ?? "");
          const log = event.outcome === "failure" && !expected ? console.error : console.info;
          log(JSON.stringify({ event: "classifieds.photos.operation", service: "api-worker", environment: env.WORKERS_ENVIRONMENT,
            release: env.CF_VERSION_METADATA?.id ?? "unknown", ...context, ...event }));
        },
      });
    },
  };
}
