import type { AdvertiserProfileData } from "@tudomacae/advertiser-identity/model";
import type { ReferredBusiness } from "@tudomacae/advertiser-identity/businessReferral";
import { hasCompletedPublication } from "@tudomacae/ads/visibility";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import { z } from "zod";

const activated = z.object({ id: z.string(), status: z.literal("active") }).loose();
const identified = z.object({ id: z.string() }).loose();
const publication = z.object({ adId: z.string() }).loose();

/** The Ad a write left active: the status comes from the write itself, never from a later read that a pause may already have changed. */
function activatedAd(operation: string, input: unknown, result: unknown): string | undefined {
  if (operation === "publications.publish") return publication.safeParse(result).data?.adId;
  // `ads.create` takes no status: every Ad it creates is born active.
  if (operation === "ads.create") return identified.safeParse(result).data?.id;
  return operation.startsWith("ads.") ? activated.safeParse(input).data?.id : undefined;
}

/**
 * With the points store on, a change by a referred owner credits its referrer at once, so the credit
 * does not wait for the referrer to open its progress. A crediting failure never fails the change.
 */
export function createReferralCrediting(dependencies: {
  persistence: ClassifiedsPersistence;
  released: (() => Promise<boolean>) | undefined;
  owned: () => Promise<AdvertiserProfileData[]>;
  progress: {
    referredBefore(profiles: AdvertiserProfileData[]): Promise<ReferredBusiness[]>;
    creditReferrers(referred: AdvertiserProfileData[], written?: { before: ReferredBusiness[]; publicAdOf: ReadonlySet<string> }): Promise<void>;
  };
  failed(error: unknown): void;
}) {
  const open = async () => await dependencies.released?.().catch(() => false) === true;

  /** A publish repeated after it concluded answers like the first one and proves no activation. */
  async function concluded(operation: string, input: unknown) {
    const id = operation === "publications.publish" ? identified.safeParse(input).data?.id : undefined;
    return id !== undefined && (await dependencies.persistence.read("ad", id))?.body.publicationState === "published";
  }

  /** The Profile of an Ad that, apart from its status, the public listing shows: complete, not being deleted, and neither it nor its Business hidden. */
  async function publicAdProfile(adId: string) {
    const record = (await dependencies.persistence.page({ kind: "ad", id: adId, publiclyVisible: true, limit: 1 })).items[0];
    if (!record || !hasCompletedPublication(record.body) || record.body.deleting === true) return undefined;
    return String(record.body.advertiserProfileId ?? record.body.profileId);
  }

  return {
    async after<T>(result: T): Promise<T> {
      if (!await open()) return result;
      await dependencies.owned().then(profiles => dependencies.progress.creditReferrers(profiles)).catch(dependencies.failed);
      return result;
    },

    /** Credits with what an Ad write proved: the referred Profiles are read before it, so their versions bound the moment it committed (#737). */
    async aroundAdWrite<T>(operation: string, input: unknown, write: () => Promise<T>): Promise<T> {
      if (!await open()) return write();
      // Read before the write starts, or the read could see the Profile after a change that happened since the write committed.
      const snapshot = await dependencies.owned()
        .then(async profiles => ({ profiles, before: await dependencies.progress.referredBefore(profiles), repeated: await concluded(operation, input) }))
        .catch((error: unknown) => void dependencies.failed(error));
      const result = await write();
      if (!snapshot) return result;
      const adId = snapshot.repeated ? undefined : activatedAd(operation, input, result);
      await (adId ? publicAdProfile(adId) : Promise.resolve(undefined))
        .then(profileId => dependencies.progress.creditReferrers(snapshot.profiles, { before: snapshot.before, publicAdOf: new Set(profileId ? [profileId] : []) }))
        .catch(dependencies.failed);
      return result;
    },
  };
}
