import { z } from "zod";
import { AdvertiserProfileAccessError } from "./advertiserProfiles";
import { isOwnedAdvertiserProfile, type ActivityArea, type AdvertiserProfileData } from "./model";

/** How long the titular can restore a trashed identity before the hourly maintenance deletes it for good. */
export const identityTrashRetentionMs = 30 * 24 * 60 * 60 * 1000;

export const identityTrashSchema = z.strictObject({ id: z.string().trim().min(1) });
const actorInput = identityTrashSchema.extend({ actorId: z.string().trim().min(1) });

export type TrashAdStatus = "active" | "paused";
export interface TrashableAd { id: string; status: TrashAdStatus; trashRestoreStatus?: TrashAdStatus | undefined }
export interface IdentityTrashSnapshot { profile: AdvertiserProfileData | null; ads: TrashableAd[] }
/** Effects one decision asks the store to apply atomically; `null` means the identity is already in the requested state. */
export interface IdentityTrashChange {
  trashedAt: number | null;
  purgeAt: number | null;
  ads: { id: string; status: TrashAdStatus; trashRestoreStatus: TrashAdStatus | null }[];
}
export interface IdentityTrashStore {
  /**
   * Reads the snapshot and applies the decided change; repeats `decide` on a concurrent write. A store may apply a
   * large ad set over several transactions, calling `decide` again for each one, so nothing shows while its profile
   * is trashed: a trash pauses the ads before the profile, a restore shows the profile before the ads.
   */
  change(id: string, decide: (snapshot: IdentityTrashSnapshot) => IdentityTrashChange | null): Promise<void>;
}
/** The identity's trash state after the operation, the ads whose status it changed and the Áreas whose listings change with it. */
export interface IdentityTrashResult { profileId: string; trashedAt: number | null; purgeAt: number | null; ads: string[]; activityAreas: ActivityArea[] }

export function identityTrashPurgeAt(trashedAt: number) {
  return trashedAt + identityTrashRetentionMs;
}

function restoredAds(ads: TrashableAd[]): IdentityTrashChange["ads"] {
  return ads.flatMap(ad => ad.trashRestoreStatus === undefined ? [] : [{ id: ad.id, status: ad.trashRestoreStatus, trashRestoreStatus: null }]);
}

/**
 * A restore shows the profile before its ads, so an interrupted one leaves a restored profile with ads still
 * paused by the trash. This finishes it, for the titular's next restore and for the hourly maintenance.
 */
export function finishInterruptedRestore(snapshot: IdentityTrashSnapshot): IdentityTrashChange | null {
  if (!snapshot.profile || snapshot.profile.trashedAt !== undefined) return null;
  const ads = restoredAds(snapshot.ads);
  return ads.length ? { trashedAt: null, purgeAt: null, ads } : null;
}

function ownProfile(snapshot: IdentityTrashSnapshot, actorId: string) {
  const { profile } = snapshot;
  if (!profile || !isOwnedAdvertiserProfile(profile) || profile.userId !== actorId) throw new AdvertiserProfileAccessError("not-found");
  return profile;
}

/**
 * Only the titular trashes or restores. Trashing pauses every ad of the identity and remembers each one's
 * status, so public listings, which show active ads only, drop them without a trash-specific filter.
 */
export function createAdvertiserIdentityTrash(dependencies: { store: IdentityTrashStore; now(): number }) {
  async function run(input: unknown, decide: (profile: AdvertiserProfileData, ads: TrashableAd[]) => IdentityTrashChange | null) {
    const value = actorInput.parse(input);
    let outcome: IdentityTrashResult | undefined;
    // Every decision may be applied, in whole or in part, so the result reports each ad any of them changed.
    const changed = new Set<string>();
    await dependencies.store.change(value.id, (snapshot) => {
      const profile = ownProfile(snapshot, value.actorId);
      const change = decide(profile, snapshot.ads);
      for (const ad of change?.ads ?? []) changed.add(ad.id);
      const trashedAt = change ? change.trashedAt : profile.trashedAt ?? null;
      outcome = { profileId: profile.id, trashedAt, purgeAt: trashedAt === null ? null : identityTrashPurgeAt(trashedAt), ads: [...changed], activityAreas: profile.activityAreas ?? [] };
      return change;
    });
    return outcome!;
  }
  return {
    trash(input: unknown): Promise<IdentityTrashResult> {
      return run(input, (profile, ads) => {
        if (profile.trashedAt !== undefined) return null;
        const trashedAt = dependencies.now();
        return {
          trashedAt, purgeAt: identityTrashPurgeAt(trashedAt),
          ads: ads.filter(ad => ad.trashRestoreStatus === undefined).map(ad => ({ id: ad.id, status: "paused", trashRestoreStatus: ad.status })),
        };
      });
    },
    restore(input: unknown): Promise<IdentityTrashResult> {
      return run(input, (profile, ads) => {
        if (profile.trashedAt === undefined) return finishInterruptedRestore({ profile, ads });
        // Past the window the identity awaits only the purge; it is as gone to the titular as a deleted one.
        if (dependencies.now() >= identityTrashPurgeAt(profile.trashedAt)) throw new AdvertiserProfileAccessError("not-found");
        return { trashedAt: null, purgeAt: null, ads: restoredAds(ads) };
      });
    },
  };
}
