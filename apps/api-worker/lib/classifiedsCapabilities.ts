import { createBusinessCatalog } from "@tudomacae/advertiser-identity/business";
import { createAdvertiserIdentityDeletion } from "@tudomacae/advertiser-identity/identityDeletion";
import { isAdImagePath } from "@tudomacae/ads/imagePath";
import { createClassifiedsIdentityDeletionStore } from "./db/classifiedsIdentityDeletion";
import { createClassifiedsIdentityTrashOperations } from "./db/classifiedsIdentityTrash";
import { createClassifiedsOfferings } from "./classifiedsOfferings";
import { createClassifiedsBusinessClaims } from "./classifiedsBusinessClaims";
import { createClassifiedsBusinessInvitationStore } from "./db/classifiedsBusinessInvitations";
import { createBusinessClaimNotifier } from "./businessClaimNotifier";
import { createClassifiedsModeration, createModerationNotifier, notifyingIdentityDeletion } from "./classifiedsModeration";
import { withoutWithheldModeration } from "@tudomacae/advertiser-identity/moderation";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { createClassifiedsAds } from "./classifiedsAds";
import type { OfferEvent } from "./offerEvents";
import supportedIcons from "./supportedIcons.json";
import { slugify } from "@tudomacae/text-normalization/slugify";
import { createCategoryManagement } from "@tudomacae/categories/categoryManagement";
import { createCategoryCatalog } from "@tudomacae/categories/categoryCatalog";
import { createCategoryMaintenance } from "@tudomacae/categories/maintenance";
import { createCategoryLifecycle } from "@tudomacae/categories/categoryLifecycle";
import { createSubcategoryLifecycle } from "@tudomacae/categories/subcategoryLifecycle";
import initialCategories from "@tudomacae/categories/initialCategories";
import { createAdvertiserProfiles, AdvertiserProfileAccessError } from "@tudomacae/advertiser-identity/advertiserProfiles";
import { createAdvertiserProfileAdministration } from "@tudomacae/advertiser-identity/administration";
import type { ClassifiedsReadOperation, ClassifiedsWriteOperation } from "@tudomacae/classifieds-client/protocol";
import { createClassifiedsCategoryStores } from "./db/classifiedsCategories";
import { createClassifiedsProfileStore } from "./db/classifiedsProfiles";
import { createClassifiedsAdministrationStore } from "./db/classifiedsAdministration";
import { activityAreaActive } from "./db/classifiedsSupport";
import { createClassifiedsBusinessCatalogStore, readBusinessCatalogSnapshot } from "./db/classifiedsBusinessCatalog";
import { createClassifiedsBusinessReferrals } from "./db/classifiedsBusinessReferrals";
import { createClassifiedsFavorites } from "./classifiedsFavorites";
import { createClassifiedsOfferNotices } from "./classifiedsOfferNotices";
import type { ClassifiedsCapabilityDependencies } from "./classifiedsCapabilityDependencies";

/** `mcp` marks an administrator acting through the OAuth-protected MCP endpoint. */
export type ClassifiedsChannel = "administration" | "mcp";
export type ClassifiedsActor = { uid: string; admin: boolean; editor: boolean; email?: string; emailVerified?: boolean; channel: ClassifiedsChannel };
const reference = z.object({ id: z.string().min(1) });
const area = z.object({ categoryId: z.string().min(1), subcategoryId: z.string().min(1), civilDate: z.string().optional() });
const businessList = z.object({
  namePrefix: z.string().max(100).optional(), categoryId: z.string().min(1).optional(), cursor: z.string().max(4096).optional(), limit: z.number().int().optional(),
  activityArea: z.object({ categoryId: z.string().min(1), subcategoryId: z.string().min(1) }).optional(),
});
const businessByName = z.object({ name: z.string().max(100) });
const businessPreview = z.object({ categoryId: z.string(), civilDate: z.string() });
const ownedIds = z.object({ ids: z.array(z.string().min(1).max(128)).max(100) });
const fields = z.record(z.string(), z.unknown());
const icons = new Set(supportedIcons);

/** Marks the events of admin and editor accounts, which PostHog's internal-user filter excludes. */
function actorOfferEvents(actor: ClassifiedsActor | undefined, record: ((event: OfferEvent) => void) | undefined) {
  const internal = actor?.admin === true || actor?.editor === true ? { internalActor: true } : {};
  return (event: OfferEvent) => record?.({ ...event, ...internal });
}

/** One request decides the release once, so what a deletion records about its notice matches the notice it sends. */
function decidedOnce(read: (() => Promise<boolean>) | undefined) {
  let decision: Promise<boolean> | undefined;
  return read && (() => decision ??= read());
}

/** Only verified actors enter this composition: HTTP authentication builds them, and `syntheticJourney.ts` holds the one fixed actor. */
export function createClassifiedsCapabilities(dependencies: ClassifiedsCapabilityDependencies) {
  const { actor, persistence } = dependencies;
  const unsubscribeInput = z.strictObject({ token: z.string().min(1).max(100) });
  const now = dependencies.now ?? Date.now;
  const newId = dependencies.newId ?? randomUUID;
  const recordOfferEvent = actorOfferEvents(actor, dependencies.recordOfferEvent);
  const moderationReleased = decidedOnce(dependencies.moderationReleased);
  const notifyModeration = createModerationNotifier({ ...dependencies, now });
  const moderation = createClassifiedsModeration({ ...dependencies, moderationReleased, now, notify: notifyModeration });
  const digest = (value: string) => createHash("sha256").update(value).digest("hex");
  const taxonomy = createClassifiedsCategoryStores({ persistence, actorId: actor?.uid ?? "", now, newId });
  const management = createCategoryManagement({ store: taxonomy.management, slugify, isSupportedIcon: name => icons.has(name) });
  const catalog = createCategoryCatalog(taxonomy.catalog);
  const maintenance = createCategoryMaintenance({ management, categories: taxonomy.categories, subcategories: taxonomy.subcategories, slugify, newIdempotencyKey: newId });
  const recordIdentityCreated: Parameters<typeof createAdvertiserProfiles>[0]["recordIdentityCreated"] = ({ actorId, identityId, identityType, referredBy }) => {
    recordOfferEvent({ name: "advertiser_identity_created", actorId, identityId, ...(identityType ? { identityType } : {}) });
    if (referredBy) recordOfferEvent({ name: "business_referral_attributed", actorId, identityId, referrerId: referredBy });
  };
  const profiles = createAdvertiserProfiles({
    store: createClassifiedsProfileStore({ persistence, actorId: actor?.uid ?? "", admin: actor?.admin === true, now, newId, photoUrl: dependencies.photoUrl }),
    activityAreaCatalog: { isActive: value => activityAreaActive(persistence, value) },
    now, digest, recordIdentityCreated,
    referralIgnored: ({ reason }) => console.info(JSON.stringify({ event: "business_referral_ignored", service: "api-worker", environment: dependencies.environment ?? "qualification", release: dependencies.release ?? "unknown", outcome: "ignored", correlationId: dependencies.correlationId, reason })),
  });
  const ads = createClassifiedsAds({ ...dependencies, moderationReleased, now, newId, recordOfferEvent, notifyModeration, recordIdentityCreated, referrerOf: profiles.referrerOf });
  const { progress: referralProgress, partners: referralPartners } = createClassifiedsBusinessReferrals(persistence, dependencies.database, now);
  const offerNotices = createClassifiedsOfferNotices({ ...dependencies, now, progress: referralProgress, recordOfferEvent });
  const favorites = createClassifiedsFavorites({ persistence, database: dependencies.database, photoUrl: dependencies.photoUrl, now, released: dependencies.referralProgramReleased });
  const identityDeletion = createAdvertiserIdentityDeletion({
    store: createClassifiedsIdentityDeletionStore({ persistence, now, noticesReleased: moderationReleased }), digest, ownsImagePath: isAdImagePath, now,
    reportImageCleanupSkipped: value => console.info(JSON.stringify({ event: "identity_deletion_shared_images_preserved", service: "api-worker", environment: dependencies.environment ?? "qualification", release: dependencies.release ?? "unknown", outcome: "preserved", correlationId: value.correlationId, count: value.count })),
  });
  const identityTrash = createClassifiedsIdentityTrashOperations({ persistence, now, titular: () => authenticated().uid, profiles });
  const businessCatalog = () => createBusinessCatalog(createClassifiedsBusinessCatalogStore(persistence, dependencies.photoUrl));
  const business = businessCatalog();
  const snapshot = <T>(read: (catalog: ReturnType<typeof createBusinessCatalog>) => Promise<T>) => readBusinessCatalogSnapshot(() => read(businessCatalog()));
  const offerings = createClassifiedsOfferings({ persistence, now, newId, flag: dependencies.offeringFlag, observe: dependencies.observeOffering, isPublicBusiness: async id => Boolean(await business.read({ id })) });
  // The claim event belongs to the claimant who now owns the Business, never to the reviewing administrator.
  const businessClaims = createClassifiedsBusinessClaims({ persistence, now, newId,
    photos: dependencies.claimPhotos, photosReleased: dependencies.claimPhotosReleased, contestsReleased: dependencies.claimContestsReleased,
    claimed: ({ businessId, ownerId }) => dependencies.recordOfferEvent?.({ name: "business_claimed", actorId: ownerId, identityId: businessId, identityType: "business" }),
    notify: createBusinessClaimNotifier({ persistence, actorEmail: actor?.email, now, sendMail: dependencies.sendMail, publicOrigin: dependencies.publicOrigin, administratorEmails: dependencies.administratorEmails,
      warn: (event, details) => console.warn(JSON.stringify({ severity: "WARNING", event, service: "api-worker", environment: dependencies.environment ?? "unknown", release: dependencies.release ?? "unknown", correlationId: dependencies.correlationId, outcome: "failed", ...details })) }) });
  const subcategories = createSubcategoryLifecycle({ subcategories: taxonomy.subcategories, activityAreas: { removeAll: profiles.removeActivityArea } });
  const categories = createCategoryLifecycle({ categories: taxonomy.categories, subcategories });
  const administration = createAdvertiserProfileAdministration({ store: createClassifiedsAdministrationStore({ persistence, now, newId, digest, photoUrl: dependencies.photoUrl }), now, digestConfirmationEvidence: digest });
  function authenticated() {
    if (!actor) throw new AdvertiserProfileAccessError("forbidden");
    return actor;
  }
  function administrator() {
    const value = authenticated();
    if (!value.admin) throw new AdvertiserProfileAccessError("forbidden");
    return value;
  }
  function adminInput(input: unknown) {
    const value = administrator();
    return { ...fields.parse(input), actorId: value.uid, channel: value.channel, correlationId: dependencies.correlationId };
  }
  /** Assessments read only the session owner's stored Profiles, never caller-supplied data. */
  async function ownedProfiles(input: unknown) {
    const { uid } = authenticated();
    const { ids } = ownedIds.parse(input);
    const owned = new Map((await profiles.listForUser(uid)).map(profile => [profile.id, profile]));
    return ids.map((id) => {
      const profile = owned.get(id);
      if (!profile) throw new AdvertiserProfileAccessError("not-found");
      return profile;
    });
  }
  const isAdOperation = (operation: string) => operation.startsWith("ads.") || operation.startsWith("publications.");
  /**
   * With the points store on, a change by a referred owner credits its referrer at once, so the credit
   * does not wait for the referrer to open its progress. A crediting failure never fails the change.
   */
  async function creditReferrersAfter<T>(result: T): Promise<T> {
    if (await dependencies.pointsStoreReleased?.().catch(() => false) !== true) return result;
    await profiles.listForUser(authenticated().uid).then(referralProgress.creditReferrers).catch(error => console.warn(JSON.stringify({
      severity: "WARNING", event: "business_referral_credit_failed", service: "api-worker", environment: dependencies.environment ?? "qualification",
      release: dependencies.release ?? "unknown", outcome: "failed", correlationId: dependencies.correlationId, error: error instanceof Error ? error.name : "unknown",
    })));
    return result;
  }
  const isPointsStoreOperation = (operation: string) => operation.startsWith("offerNotices.") || operation.startsWith("offersConsent.");
  const readHandlers: Partial<Record<ClassifiedsReadOperation, (input: unknown) => unknown>> = {
    "categories.catalog": () => catalog.list(),
    "categories.list": input => management.listCategories(input ?? {}),
    "subcategories.list": input => management.listSubcategories(input),
    "subcategories.resolve": (input) => {
      const value = z.object({ categorySlug: z.string(), subcategorySlug: z.string() }).parse(input);
      return maintenance.resolveSubcategoryBySlugs(value.categorySlug, value.subcategorySlug);
    },
    "business.read": input => business.read(reference.parse(input)),
    "business.list": (input) => {
      const query = businessList.parse(input ?? {});
      return snapshot(read => read.list(query));
    },
    "business.sitemap": () => snapshot(read => read.listAll()),
    "business.preview": (input) => {
      const query = businessPreview.parse(input);
      return snapshot(read => read.previewCategory(query));
    },
    "business.claimableByName": (input) => {
      const query = businessByName.parse(input);
      return snapshot(read => read.findClaimableByName(query));
    },
    "business.areas": () => snapshot(read => read.listRepresentedActivityAreas()),
    "business.assessOwned": async input => business.assessMany(await ownedProfiles(input)),
    "business.referralProgress": async input => referralProgress.assess(await ownedProfiles(input)),
    "business.referralPartners": input => referralPartners.read(reference.parse(input)),
    "profiles.public": input => profiles.readPublic(reference.parse(input)),
    "profiles.area": input => profiles.listForActivityArea(area.parse(input)),
    "profiles.owned": (input) => {
      authenticated();
      return profiles.verifyOwnership({ ...reference.parse(input), userId: authenticated().uid });
    },
    "profiles.mine": () => profiles.listForUser(authenticated().uid),
    ...identityTrash.reads,
    "profiles.forOwner": (input) => {
      authenticated();
      const { userId } = z.object({ userId: z.string().min(1).max(128) }).parse(input);
      if (userId !== authenticated().uid) administrator();
      return profiles.listForUser(userId);
    },
    "profiles.all": () => {
      administrator();
      return profiles.listAll();
    },
    "profiles.private": (input) => {
      authenticated();
      const value = reference.parse(input);
      return authenticated().admin ? profiles.read(value) : profiles.verifyOwnership({ ...value, userId: authenticated().uid });
    },
    "profiles.identity.preview": input => identityDeletion.preview(adminInput(input)),
    "profiles.admin.list": (input) => {
      administrator();
      return administration.list(input ?? {});
    },
    "profiles.admin.get": (input) => {
      administrator();
      return administration.get(input);
    },
    "profiles.admin.duplicates": (input) => {
      administrator();
      return administration.findDuplicates(input);
    },
  };
  const writeHandlers: Partial<Record<ClassifiedsWriteOperation, (input: unknown) => unknown>> = {
    "profiles.create": (input) => {
      authenticated();
      const value = fields.parse(input);
      const operationId = z.string().min(1).parse(value.operationId);
      return profiles.create({ ...value, userId: authenticated().uid, operationId } as Parameters<typeof profiles.create>[0]);
    },
    "profiles.update": async (input) => {
      authenticated();
      return creditReferrersAfter(await profiles.update(fields.parse(input) as Parameters<typeof profiles.update>[0]));
    },
    "profiles.classify": (input) => {
      authenticated();
      return profiles.classify({ ...fields.parse(input), userId: authenticated().uid } as Parameters<typeof profiles.classify>[0]);
    },
    "profiles.identity.delete": input => notifyingIdentityDeletion({ persistence, moderationReleased, notify: notifyModeration, remove: identityDeletion.delete }, adminInput(input)),
    ...identityTrash.writes,
    // A restore can make a referred Business valid again, like an edit or an Ad write.
    "profiles.restore": async input => creditReferrersAfter(await identityTrash.writes["profiles.restore"](input)),
    "profiles.admin.create": input => administration.create(adminInput(input)),
    "profiles.admin.update": input => administration.update(adminInput(input)),
    "profiles.admin.delete": input => administration.delete(adminInput(input)),
    "categories.create": (input) => {
      administrator();
      return management.createCategory(input);
    },
    "subcategories.create": (input) => {
      administrator();
      return management.createSubcategory(input);
    },
  };
  /** Taxonomy maintenance requires a human administrator before the operation is resolved. */
  const maintenanceHandlers: Partial<Record<ClassifiedsWriteOperation, (input: unknown) => unknown>> = {
    "categories.update": input => management.updateCategory(input),
    "categories.delete": input => categories.delete(reference.parse(input)),
    "categories.seed": () => maintenance.seed(initialCategories),
    "subcategories.update": input => maintenance.updateSubcategory(input),
    "subcategories.delete": input => subcategories.delete(area.parse(input)),
  };
  async function answer(operation: ClassifiedsReadOperation, input: unknown) {
    if (isAdOperation(operation)) return ads.read(operation, input);
    if (operation.startsWith("offerings.")) {
      if (operation === "offerings.management") authenticated();
      return offerings.read(operation, input, actor);
    }
    if (operation === "claims.contestable") return businessClaims.readPublic(input);
    if (operation.startsWith("claims.")) return businessClaims.read(operation, input, authenticated());
    if (operation.startsWith("favorites.")) return favorites.read(operation, input, authenticated());
    if (operation.startsWith("moderation.")) {
      administrator();
      return moderation.read(operation, input);
    }
    if (isPointsStoreOperation(operation)) return offerNotices.read(operation, input, authenticated);
    return readHandlers[operation]?.(input);
  }
  return {
    async read(operation: ClassifiedsReadOperation, input: unknown) {
      const value = await answer(operation, input);
      return actor?.admin ? value : withoutWithheldModeration(value);
    },
    async write(operation: ClassifiedsWriteOperation, input: unknown) {
      // The unsubscribe token is the recipient's only credential; it can do nothing but stop invitations.
      if (operation === "invitations.unsubscribe")
        return { unsubscribed: await createClassifiedsBusinessInvitationStore(persistence).unsubscribe(unsubscribeInput.parse(input).token, now()) };
      if (isPointsStoreOperation(operation)) return offerNotices.write(operation, input, authenticated);
      authenticated();
      if (isAdOperation(operation)) return creditReferrersAfter(await ads.write(operation, input));
      if (operation.startsWith("offerings.")) return offerings.write(operation, input, authenticated());
      if (operation.startsWith("claims.")) return businessClaims.write(operation, input, authenticated());
      if (operation.startsWith("favorites.")) return favorites.write(operation, input, authenticated());
      if (operation.startsWith("moderation.")) return moderation.write(operation, input, authenticated());
      const handler = writeHandlers[operation];
      if (handler) return handler(input);
      administrator();
      return maintenanceHandlers[operation]?.(input);
    },
  };
}
