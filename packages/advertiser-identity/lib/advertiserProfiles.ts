import {
  isClaimableAdvertiserProfile,
  isOwnedAdvertiserProfile,
  type ActivityArea,
  type AdvertiserIdentityType,
  type PublicAdvertiserProfileData,
} from "../model";
import {
  activityAreaSchema,
  classifyAdvertiserProfileSchema,
  createAdvertiserProfileSchema,
  getAdvertiserProfileSchema,
  updateAdvertiserProfileSchema,
  type CreateAdvertiserProfileInput,
  type ClassifyAdvertiserProfileInput,
  type UpdateAdvertiserProfileInput,
} from "./validation";
import {
  AdvertiserProfileAccessError,
  activityAreaCivilDate,
  assertIdentityTypeAvailable,
  isPubliclyEligible,
  profileCreationReplay,
  toPublicProfile,
  trackedCreationReplay,
  withoutActivityArea,
  type ActivityAreaCatalog,
  type ValidateProfileWrite,
} from "./advertiserProfileRules";
import { AdvertiserIdentityTypeConflict } from "./profileConflicts";
import { deterministicRotationScore } from "./deterministicRotation";
import { acceptedReferrer, type IgnoredReferralReason } from "./businessReferrals";
import type { ProfileStore } from "./profileStore";

export function createAdvertiserProfiles(dependencies: {
  store: ProfileStore;
  now(): number;
  digest(value: string): string;
  activityAreaCatalog: ActivityAreaCatalog;
  /** Runs after the write commits, once per identity an account creates; a replayed creation does not call it. */
  recordIdentityCreated?(input: { actorId: string; identityId: string; identityType?: AdvertiserIdentityType; referredBy?: string }): void;
  /** A creation that carried a referral the rules reject still succeeds, without `referredBy`. */
  referralIgnored?(input: { reason: IgnoredReferralReason }): void;
}) {
  const validateActivityAreas = (areas: ActivityArea[]): ValidateProfileWrite => async (catalog) => {
    const active = await Promise.all(areas.map(area => catalog.isActive(area)));
    if (active.includes(false)) throw new TypeError("Categoria ou subcategoria inválida ou inativa");
  };
  const read = async ({ id }: { id: string }) =>
    dependencies.store.getById(getAdvertiserProfileSchema.parse({ id }).id);
  const verifyOwnership = async (input: { id: string; userId: string }) => {
    const profile = await read(input);
    if (!profile || !isOwnedAdvertiserProfile(profile) || profile.trashedAt !== undefined) throw new AdvertiserProfileAccessError("not-found");
    if (profile.userId !== input.userId)
      throw new AdvertiserProfileAccessError("forbidden");
    return profile;
  };
  /** The referral a new profile keeps, whichever entry creates it; an existing profile never gains or changes one. */
  const referrerOf = (value: unknown, userId: string) =>
    acceptedReferrer(value, userId, { getById: dependencies.store.getById, activityAreas: dependencies.activityAreaCatalog }, dependencies.referralIgnored);
  return {
    referrerOf,
    async create(input: CreateAdvertiserProfileInput & { userId: string; operationId?: string; referredBy?: unknown }) {
      const fields = createAdvertiserProfileSchema.parse({
        title: input.title,
        description: input.description,
        contacts: input.contacts,
        activityAreas: input.activityAreas,
        identityType: input.identityType,
      });
      const activityAreas = fields.activityAreas ?? [];
      const referredBy = await referrerOf(input.referredBy, input.userId);
      const now = dependencies.now();
      const record = {
        userId: input.userId,
        title: fields.title,
        description: fields.description || "",
        contacts: fields.contacts,
        activityAreas,
        ...(fields.identityType ? { identityType: fields.identityType } : {}),
        ...(referredBy ? { referredBy } : {}),
        revision: 1,
        createdAt: now,
        updatedAt: now,
      };
      const creation = trackedCreationReplay(input.operationId ? profileCreationReplay(input.userId, input.operationId, record, dependencies.digest) : undefined);
      const validateAreas = validateActivityAreas(activityAreas);
      const id = await dependencies.store.create(record, async (context) => {
        await assertIdentityTypeAvailable(context, input.userId, fields.identityType);
        await validateAreas(context);
      }, creation.replay);
      if (!creation.replayed()) dependencies.recordIdentityCreated?.({ actorId: input.userId, identityId: id, ...(fields.identityType ? { identityType: fields.identityType } : {}), ...(referredBy ? { referredBy } : {}) });
      return id;
    },
    async classify(input: ClassifyAdvertiserProfileInput) {
      const value = classifyAdvertiserProfileSchema.parse(input);
      await dependencies.store.classify(value.id, async (profile, context) => {
        if (!profile || !isOwnedAdvertiserProfile(profile)) throw new AdvertiserProfileAccessError("not-found");
        if (profile.userId !== value.userId) throw new AdvertiserProfileAccessError("forbidden");
        if (profile.identityType === value.identityType) return null;
        if (profile.identityType) throw new AdvertiserIdentityTypeConflict("already-classified");
        await assertIdentityTypeAvailable(context, value.userId, value.identityType);
        return { identityType: value.identityType, updatedAt: dependencies.now() };
      });
    },
    async update(input: UpdateAdvertiserProfileInput) {
      const fields = updateAdvertiserProfileSchema.parse(input);
      await dependencies.store.update(fields.id, {
        title: fields.title,
        description: fields.description || "",
        ...(fields.contacts !== undefined ? { contacts: fields.contacts } : {}),
        ...(fields.activityAreas !== undefined ? { activityAreas: fields.activityAreas } : {}),
        updatedAt: dependencies.now(),
      }, fields.activityAreas === undefined
        ? undefined
        : validateActivityAreas(fields.activityAreas), fields.expectedRevision);
    },
    read,
    verifyOwnership,
    async readPublic(input: {
      id: string;
    }): Promise<PublicAdvertiserProfileData | null> {
      const profile = await read(input);
      if (!profile || profile.trashedAt !== undefined || profile.moderation !== undefined) return null;
      if (
        !isOwnedAdvertiserProfile(profile)
        && !isClaimableAdvertiserProfile(profile)
      ) return null;
      return toPublicProfile(profile);
    },
    async listForUser(userId: string) {
      return (await dependencies.store.getByUserId(userId))
        .filter(profile => isOwnedAdvertiserProfile(profile) && profile.trashedAt === undefined);
    },
    /** The titular's identities in the trash, still restorable until the hourly purge removes them. */
    async listTrashedForUser(userId: string) {
      return (await dependencies.store.getByUserId(userId))
        .filter(profile => isOwnedAdvertiserProfile(profile) && profile.trashedAt !== undefined);
    },
    listAll: () => dependencies.store.getAll(),
    async removeActivityArea(area: ActivityArea) {
      const validatedArea = activityAreaSchema.parse(area);
      const associatedProfiles = await dependencies.store.getByActivityArea(
        validatedArea,
      );

      for (const profile of associatedProfiles) {
        await dependencies.store.updateActivityAreas(profile.id, current =>
          withoutActivityArea(current, validatedArea));
      }
    },
    async listForActivityArea(input: ActivityArea & { civilDate?: string }) {
      const area = activityAreaSchema.parse(input);
      const civilDate = input.civilDate ?? activityAreaCivilDate(dependencies.now());

      const [active, profiles] = await Promise.all([
        dependencies.activityAreaCatalog.isActive(area),
        dependencies.store.getByActivityArea(area),
      ]);
      if (!active) return [];

      return profiles
        .filter(isPubliclyEligible)
        .sort((left, right) => {
          const leftHash = deterministicRotationScore(
            `${civilDate}:${area.categoryId}:${area.subcategoryId}:${left.id}`,
          );
          const rightHash = deterministicRotationScore(
            `${civilDate}:${area.categoryId}:${area.subcategoryId}:${right.id}`,
          );
          return leftHash - rightHash || left.id.localeCompare(right.id);
        })
        .slice(0, 6)
        .map(toPublicProfile);
    },
  };
}
