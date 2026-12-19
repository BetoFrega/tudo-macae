import { createAdvertiserIdentityTrash, identityTrashPurgeAt, type IdentityTrashChange, type IdentityTrashStore, type TrashableAd } from "@tudomacae/advertiser-identity/identityTrash";
import type { createAdvertiserProfiles } from "@tudomacae/advertiser-identity/profiles";
import { hasCompletedPublication } from "@tudomacae/ads/visibility";
import type { ClassifiedsPersistence, RecordBody, Transaction } from "@tudomacae/classifieds-persistence";
import { asBody, persistenceLimits } from "@tudomacae/classifieds-persistence/records";
import { z } from "zod";
import { allRecords, parseStored, profileData } from "./classifiedsSupport";

// Only the fields the trash decides on, so a legacy ad missing unrelated fields still moves with its profile.
const trashableAd = z.object({ status: z.enum(["active", "paused"]).catch("paused"), trashRestoreStatus: z.enum(["active", "paused"]).optional() });

/** One record per trashed identity, keyed by its id: the hourly purge reads due ones without scanning every profile. */
const trashNamespace = "identity_trash";

async function trashableAds(tx: Transaction, profileId: string): Promise<TrashableAd[]> {
  const records = (await allRecords(tx, { kind: "ad", profileId })).items.filter(record => hasCompletedPublication(record.body as { publicationState?: string }));
  return records.map((record) => {
    const ad = parseStored(trashableAd, record.body);
    return { id: record.id, status: ad.status, ...(ad.trashRestoreStatus ? { trashRestoreStatus: ad.trashRestoreStatus } : {}) };
  });
}

const revisionOf = (body: RecordBody) => (typeof body.revision === "number" ? body.revision : 1);

async function applyAd(tx: Transaction, next: IdentityTrashChange["ads"][number]) {
  const record = await tx.read("ad", next.id);
  if (!record) return;
  const { trashRestoreStatus: _previous, ...body } = record.body;
  tx.put({ ...record, body: asBody({ ...body, status: next.status, ...(next.trashRestoreStatus === null ? {} : { trashRestoreStatus: next.trashRestoreStatus }), revision: revisionOf(body) + 1 }) });
}

async function applyRegistration(tx: Transaction, id: string, purgeAt: number | null) {
  const registration = await tx.read("operation", id, trashNamespace);
  if (purgeAt !== null) tx.put({ kind: "operation", namespace: trashNamespace, id, body: asBody({ purgeAt }) });
  else if (registration) tx.remove("operation", id, trashNamespace);
}

/** Ads changed per transaction, leaving room for the profile and its purge registration under the command cap. */
const adsPerTransaction = persistenceLimits.commands - 2;

/**
 * Applies the ads in batches before the profile, so an interrupted trash or restore leaves the profile in its
 * previous state and the titular can repeat it; each batch decides again and skips the ads already changed.
 */
export function createClassifiedsIdentityTrashStore(persistence: ClassifiedsPersistence, now: () => number): IdentityTrashStore {
  return {
    async change(id, decide) {
      let done = false;
      while (!done) {
        ({ value: done } = await persistence.transact(null, async (tx) => {
          const profile = await tx.read("profile", id);
          const change = decide({ profile: profile ? profileData(profile) : null, ads: profile ? await trashableAds(tx, id) : [] });
          if (!profile || !change) return true;
          for (const next of change.ads.slice(0, adsPerTransaction)) await applyAd(tx, next);
          if (change.ads.length > adsPerTransaction) return false;
          const { trashedAt: _previous, ...rest } = profile.body;
          tx.put({ ...profile, body: asBody({ ...rest, ...(change.trashedAt === null ? {} : { trashedAt: change.trashedAt }), revision: revisionOf(rest) + 1, updatedAt: now() }) });
          await applyRegistration(tx, id, change.purgeAt);
          return true;
        }));
      }
    },
  };
}

/** The hourly purge's view of the trash: identities whose restore window has closed. */
export function createClassifiedsIdentityTrashRegistry(persistence: ClassifiedsPersistence) {
  return {
    async due(at: number, limit: number) {
      const { items } = await allRecords(persistence, { kind: "operation", namespace: trashNamespace });
      const due = items.flatMap(record => (typeof record.body.purgeAt === "number" && record.body.purgeAt <= at ? [{ id: record.id, purgeAt: record.body.purgeAt }] : []));
      return due.sort((a, b) => a.purgeAt - b.purgeAt).slice(0, limit).map(entry => entry.id);
    },
    /**
     * Moves a failed purge behind every older due one, so a purge that keeps failing cannot pin the batch.
     * A profile trashed again since keeps its later deadline.
     */
    async postpone(id: string, at: number) {
      await persistence.transact(null, async (tx) => {
        const profile = await tx.read("profile", id);
        const trashedAt = profile?.body.trashedAt;
        const purgeAt = typeof trashedAt === "number" ? Math.max(at, identityTrashPurgeAt(trashedAt)) : at;
        if (await tx.read("operation", id, trashNamespace)) tx.put({ kind: "operation", namespace: trashNamespace, id, body: asBody({ purgeAt }) });
        return null;
      });
    },
    /** Keeps the registration while the profile is in the trash, so a trash that raced the purge still gets purged. */
    async release(id: string) {
      await persistence.transact(null, async (tx) => {
        const profile = await tx.read("profile", id);
        if (typeof profile?.body.trashedAt === "number") return null;
        if (await tx.read("operation", id, trashNamespace)) tx.remove("operation", id, trashNamespace);
        return null;
      });
    },
  };
}

/** The titular's trash operations, keyed by the Classifieds operations that reach them. */
export function createClassifiedsIdentityTrashOperations(dependencies: {
  persistence: ClassifiedsPersistence; now(): number; titular(): string; profiles: Pick<ReturnType<typeof createAdvertiserProfiles>, "listTrashedForUser">;
}) {
  const { persistence, now, titular, profiles } = dependencies;
  const trash = createAdvertiserIdentityTrash({ store: createClassifiedsIdentityTrashStore(persistence, now), now });
  const owned = (input: unknown) => ({ ...z.record(z.string(), z.unknown()).parse(input), actorId: titular() });
  return {
    reads: { "profiles.trashed": () => profiles.listTrashedForUser(titular()) },
    writes: { "profiles.trash": (input: unknown) => trash.trash(owned(input)), "profiles.restore": (input: unknown) => trash.restore(owned(input)) },
  };
}
