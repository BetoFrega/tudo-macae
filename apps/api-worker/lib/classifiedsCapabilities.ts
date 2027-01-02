import { createBusinessCatalog } from "@tudomacae/advertiser-identity/business";
import { createAdvertiserIdentityDeletion } from "@tudomacae/advertiser-identity/identityDeletion";
import { isAdImagePath } from "@tudomacae/ads/imagePath";
import { createClassifiedsIdentityDeletionStore } from "./db/classifiedsIdentityDeletion";
import { createClassifiedsIdentityTrashOperations } from "./db/classifiedsIdentityTrash";
import { createClassifiedsOfferings } from "./classifiedsOfferings";
import { createClassifiedsBusinessClaims } from "./classifiedsBusinessClaims";
import { createClassifiedsWhatsappClaims } from "./classifiedsWhatsappClaims";
import { unsubscribeFromBusinessInvitations } from "./db/classifiedsBusinessInvitations";
import { createBusinessClaimNotifier } from "./businessClaimNotifier";
import { createClassifiedsModeration, createModerationNotifier, notifyingIdentityDeletion } from "./classifiedsModeration";
import { createClassifiedsContentReports } from "./classifiedsContentReports";
import { withoutWithheldModeration } from "@tudomacae/advertiser-identity/moderation";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { createClassifiedsAds } from "./classifiedsAds";
import { actorOfferEvents } from "./offerEvents";
import { decidedOnce } from "./flagRelease";
import supportedIcons from "./supportedIcons.json";
import { slugify } from "@tudomacae/text-normalization/slugify";
import { createCategoryManagement } from "@tudomacae/categories/categoryManagement";
import { createCategoryCatalog } from "@tudomacae/categories/categoryCatalog";
import { createCategoryMaintenance } from "@tudomacae/categories/maintenance";
import { createCategoryLifecycle } from "@tudomacae/categories/categoryLifecycle";
import { createSubcategoryLifecycle } from "@tudomacae/categories/subcategoryLifecycle";
import initialCategories from "@tudomacae/categories/initialCategories";
import { createAdvertiserProfiles, AdvertiserProfileAccessError } from "@tudomacae/advertiser-identity/advertiserProfiles";
import type { ClassifiedsReadOperation, ClassifiedsWriteOperation } from "@tudomacae/classifieds-client/protocol";
import { createClassifiedsCategoryStores } from "./db/classifiedsCategories";
import { createClassifiedsProfileStore } from "./db/classifiedsProfiles";
import { createClassifiedsProfileAdministration } from "./classifiedsProfileAdministration";
import { activityAreaActive } from "./db/classifiedsSupport";
import { createClassifiedsBusinessCatalogStore, readBusinessCatalogSnapshot } from "./db/classifiedsBusinessCatalog";
import { createClassifiedsBusinessReferrals } from "./db/classifiedsBusinessReferrals";
import { createClassifiedsFavorites } from "./classifiedsFavorites";
import { area, businessByName, businessList, businessPreview, ownedIds, reference } from "./classifiedsReadInputs";
import { createClassifiedsOfferNotices } from "./classifiedsOfferNotices";
import type { ClassifiedsCapabilityDependencies } from "./classifiedsCapabilityDependencies";
import { createClassifiedsBusinessTypeRequests } from "./classifiedsBusinessTypeRequests";
import { sha256 } from "./sha256";

/** `mcp` marks an administrator acting through the OAuth-protected MCP endpoint. */
export type ClassifiedsChannel = "administration" | "mcp";
export type ClassifiedsActor = { uid: string; admin: boolean; editor: boolean; email?: string; emailVerified?: boolean; channel: ClassifiedsChannel };
const fields = z.record(z.string(), z.unknown());
const icons = new Set(supportedIcons);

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
  const contentReports = createClassifiedsContentReports({ ...dependencies, moderationReleased, now, notifyOwner: notifyModeration });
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
    now, digest: sha256, recordIdentityCreated,
    referralIgnored: ({ reason }) => console.info(JSON.stringify({ event: "business_referral_ignored", service: "api-worker", environment: dependencies.environment ?? "qualification", release: dependencies.release ?? "unknown", outcome: "ignored", correlationId: dependencies.correlationId, reason })),
  });
  const ads = createClassifiedsAds({ ...dependencies, moderationReleased, now, newId, recordOfferEvent, notifyModeration, recordIdentityCreated, referrerOf: profiles.referrerOf });
  const { progress: referralProgress, partners: referralPartners } = createClassifiedsBusinessReferrals(persistence, dependencies.database, now);
  const offerNotices = createClassifiedsOfferNotices({ ...dependencies, now, progress: referralProgress, recordOfferEvent });
  const favorites = createClassifiedsFavorites({ persistence, database: dependencies.database, photoUrl: dependencies.photoUrl, now, released: dependencies.referralProgramReleased });
  const typeRequests = createClassifiedsBusinessTypeRequests({ ...dependencies, now, newId, authenticated, administrator, catalog, management, answers: taxonomy.answers });
  const identityDeletion = createAdvertiserIdentityDeletion({
    store: createClassifiedsIdentityDeletionStore({ persistence, now, noticesReleased: moderationReleased }), digest: sha256, ownsImagePath: isAdImagePath, now,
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
    claimed: ({ businessId, ownerId }) => dependencies.recordOfferEvent?.({ name: "business_claimed", actorId: ownerId, identityId: businessId, identityType: "business", method: "review" }),
    whatsapp: createClassifiedsWhatsappClaims({ persistence, now, newId, recordOfferEvent, receiver: dependencies.whatsappReceiver }),
    notify: createBusinessClaimNotifier({ persistence, actorEmail: actor?.email, now, sendMail: dependencies.sendMail, publicOrigin: dependencies.publicOrigin, administratorEmails: dependencies.administratorEmails,
      warn: (event, details) => console.warn(JSON.stringify({ severity: "WARNING", event, service: "api-worker", environment: dependencies.environment ?? "unknown", release: dependencies.release ?? "unknown", correlationId: dependencies.correlationId, outcome: "failed", ...details })) }) });
  const subcategories = createSubcategoryLifecycle({ subcategories: taxonomy.subcategories, activityAreas: { removeAll: profiles.removeActivityArea } });
  const categories = createCategoryLifecycle({ categories: taxonomy.categories, subcategories });
  const administration = createClassifiedsProfileAdministration({ persistence, now, newId, digest: sha256, photoUrl: dependencies.photoUrl, administrator, adminInput });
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
  const readHandlers: Partial<Record<ClassifiedsReadOperation, (input: unknown) => unknown>> = {
    "offerNotices.quote": input => offerNotices.read("offerNotices.quote", input, authenticated),
    "offersConsent.mine": input => offerNotices.read("offersConsent.mine", input, authenticated),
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
    ...contentReports.reads(administrator),
    ...typeRequests.reads,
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
    ...administration.reads,
  };
  const writeHandlers: Partial<Record<ClassifiedsWriteOperation, (input: unknown) => unknown>> = {
    "offerNotices.send": input => offerNotices.write("offerNotices.send", input, authenticated),
    "offersConsent.change": input => offerNotices.write("offersConsent.change", input, authenticated),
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
    ...administration.writes,
    "categories.create": (input) => {
      administrator();
      return management.createCategory(input);
    },
    "subcategories.create": (input) => {
      administrator();
      return management.createSubcategory(input);
    },
    ...typeRequests.writes,
  };
  /** Taxonomy maintenance requires a human administrator before the operation is resolved. */
  const maintenanceHandlers: Partial<Record<ClassifiedsWriteOperation, (input: unknown) => unknown>> = {
    "categories.update": input => management.updateCategory(input),
    "categories.delete": input => categories.delete(reference.parse(input)),
    "categories.seed": input => maintenance.seed(initialCategories, { onlyMissing: input === "onlyMissing" }),
    "subcategories.update": input => maintenance.updateSubcategory(input),
    "subcategories.delete": input => subcategories.delete(area.parse(input)),
  };
  /** Writes that need no account. */
  const openHandlers: Partial<Record<ClassifiedsWriteOperation, (input: unknown) => unknown>> = {
    // The unsubscribe token is the recipient's only credential; it can do nothing but stop invitations.
    "invitations.unsubscribe": async input => ({ unsubscribed: await unsubscribeFromBusinessInvitations(persistence, unsubscribeInput.parse(input).token, now()) }),
    // Its token stands for the account, as the one above.
    "offersConsent.revoke": input => offerNotices.write("offersConsent.revoke", input, authenticated),
    // Never receives the actor, so nothing ties the report to a session the browser may have.
    "reports.submitAnonymous": input => contentReports.submitAnonymous(input),
  };
  async function answer(operation: ClassifiedsReadOperation, input: unknown) {
    if (isAdOperation(operation)) return ads.read(operation, input);
    if (operation.startsWith("offerings.")) {
      if (operation === "offerings.management") authenticated();
      return offerings.read(operation, input, actor);
    }
    if (operation === "claims.contestable" || operation === "claims.whatsapp.offered") return businessClaims.readPublic(operation, input);
    if (operation.startsWith("claims.")) return businessClaims.read(operation, input, authenticated());
    if (operation.startsWith("favorites.")) return favorites.read(operation, input, authenticated());
    if (operation.startsWith("moderation.")) {
      administrator();
      return moderation.read(operation, input);
    }
    return readHandlers[operation]?.(input);
  }
  return {
    async read(operation: ClassifiedsReadOperation, input: unknown) {
      const value = await answer(operation, input);
      return actor?.admin ? value : withoutWithheldModeration(value);
    },
    async write(operation: ClassifiedsWriteOperation, input: unknown) {
      const open = openHandlers[operation];
      if (open) return open(input);
      authenticated();
      if (isAdOperation(operation)) return creditReferrersAfter(await ads.write(operation, input));
      if (operation.startsWith("offerings.")) return offerings.write(operation, input, authenticated());
      if (operation.startsWith("claims.")) return businessClaims.write(operation, input, authenticated());
      if (operation.startsWith("favorites.")) return favorites.write(operation, input, authenticated());
      if (operation.startsWith("moderation.")) return moderation.write(operation, input, authenticated());
      if (operation.startsWith("reports.")) return contentReports.write(operation, input, authenticated());
      const handler = writeHandlers[operation];
      if (handler) return handler(input);
      administrator();
      return maintenanceHandlers[operation]?.(input);
    },
  };
}
