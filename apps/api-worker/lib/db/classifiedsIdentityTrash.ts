import { createAdvertiserIdentityTrash, identityTrashPurgeAt, type IdentityTrashChange, type IdentityTrashStore, type TrashableAd } from "@tudomacae/advertiser-identity/identityTrash";
import type { createAdvertiserProfiles } from "@tudomacae/advertiser-identity/advertiserProfiles";
import { hasCompletedPublication } from "@tudomacae/ads/visibility";
import type { ClassifiedsPersistence, RecordBody, StoredRecord, Transaction } from "@tudomacae/classifieds-persistence";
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

function applyProfile(tx: Transaction, profile: StoredRecord, trashedAt: number | null, at: number) {
  const { trashedAt: previous, ...rest } = profile.body;
  if ((previous ?? null) === trashedAt) return;
  tx.put({ ...profile, body: asBody({ ...rest, ...(trashedAt === null ? {} : { trashedAt }), revision: revisionOf(rest) + 1, updatedAt: at }) });
}

async function applyRegistration(tx: Transaction, id: string, purgeAt: number | null) {
  const registration = await tx.read("operation", id, trashNamespace);
  if (purgeAt !== null) tx.put({ kind: "operation", namespace: trashNamespace, id, body: asBody({ purgeAt }) });
  else if (registration) tx.remove("operation", id, trashNamespace);
}

/** Ads changed per transaction, leaving room for the profile and its purge registration under the command cap. */
const adsPerTransaction = persistenceLimits.commands - 2;

/**
 * Applies a large ad set in batches without showing an ad of a trashed profile: a trash pauses the ads before it
 * trashes the profile, and an interrupted one leaves the profile as it was for the titular to repeat. A restore
 * shows the profile first and keeps its purge registration, due at once, until the last ad is back, so the hourly
 * maintenance finishes an interrupted one.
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
          const more = change.ads.length > adsPerTransaction;
          await Promise.all(change.ads.slice(0, adsPerTransaction).map(next => applyAd(tx, next)));
          if (more && change.trashedAt !== null) return false;
          applyProfile(tx, profile, change.trashedAt, now());
          await applyRegistration(tx, id, more ? now() : change.purgeAt);
          return !more;
        }));
      }
    },
  };
}

/** The hourly purge's view of the trash: identities whose restore window has closed, or whose restore was interrupted. */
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
