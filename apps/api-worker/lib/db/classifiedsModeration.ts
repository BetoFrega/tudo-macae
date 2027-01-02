import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { AdministrativeHistoryRecord, HistorySource } from "@tudomacae/advertiser-identity/administrativeHistory";
import { identityTypeOf } from "@tudomacae/advertiser-identity/model";
import { type ModerationAudit, type ModerationStore, type ModerationTarget, type ModerationTargetKind } from "@tudomacae/advertiser-identity/moderation";
import type { ModerationHide } from "@tudomacae/ads/types";
import { hasCompletedPublication, visibleAdImages } from "@tudomacae/ads/visibility";
import type { ClassifiedsPersistence, StoredRecord, Transaction } from "@tudomacae/classifieds-persistence";
import { asBody } from "@tudomacae/classifieds-persistence/records";
import { data } from "./classifiedsAdsRecords";
import { identityDeletionAuditId } from "./classifiedsD1IdentityDeletion";
import { withheldOf } from "./classifiedsReportPhotos";
import { readBusinessCatalogSnapshot } from "./classifiedsBusinessCatalog";
import { allRecords, jsonValue, moderationSchema, parseStored, profileData } from "./classifiedsSupport";

export const contentReportNamespace = "content_report";
const moderationAuditNamespace = "content_moderation";
const day = 24 * 60 * 60 * 1000;
/** Published in section 6 of the Privacy Policy. The active hide also stays on the content itself, so it never outlives its reason. */
const decisionRetentionMs = 730 * day;
/** The owner's own words leave first; an unanswered request also stays on the content until it is answered. */
const reviewRequestRetentionMs = 180 * day;

export const storedModeration = (moderation: unknown) => moderationSchema.safeParse(moderation).data;
export const isNoticeWithheld = (moderation: unknown) => storedModeration(moderation)?.noticeWithheld === true;

/** How the history names an audit; the namespace never holds a colon. */
const historyId = (namespace: string, id: string) => `${namespace}:${id}`;
export const deletionHistoryId = (actorId: string, idempotencyKey: string) => historyId("", identityDeletionAuditId(actorId, idempotencyKey));

/** Writes one audit in the caller's transaction, so no decision commits without its record. Resolves with its history id. */
export async function recordModerationAudit(tx: Transaction, audit: ModerationAudit) {
  const id = randomUUID();
  const retentionMs = audit.operation === "request_review" ? reviewRequestRetentionMs : decisionRetentionMs;
  await tx.read("audit", id, moderationAuditNamespace);
  tx.put({ kind: "audit", namespace: moderationAuditNamespace, id, body: asBody(jsonValue({ ...audit, createdAt: audit.at, expiresAt: audit.at + retentionMs })) });
  return historyId(moderationAuditNamespace, id);
}

/** The history then says that the notice of these decisions did not arrive. */
export async function markNoticesFailed(persistence: ClassifiedsPersistence, historyIds: string[]) {
  await persistence.transact(null, async (tx) => {
    for (const entry of historyIds) {
      const separator = entry.indexOf(":");
      const record = await tx.read("audit", entry.slice(separator + 1), entry.slice(0, separator));
      if (record) tx.put({ ...record, body: { ...record.body, noticeFailed: true } });
    }
    return null;
  });
}

/** What the audit of a profile deletion says about its notice; nothing while notices are closed or the owner deletes. */
export function deletionNoticeFacts(profile: { userId?: string | undefined; moderation?: unknown } | null, actorId: string, released: boolean) {
  if (!released || !profile || profile.userId === actorId) return {};
  if (isNoticeWithheld(profile.moderation)) return { ownerNotified: false, noticeWithheld: true as const };
  return { ownerNotified: profile.userId !== undefined };
}

const trashOf = (profile: StoredRecord | null) => (profile?.body.trashedAt === undefined ? {} : { trashed: true as const });

function businessTarget(record: StoredRecord): ModerationTarget {
  const profile = profileData(record);
  return {
    title: profile.title, personal: identityTypeOf(profile) === "personal", profileId: record.id, areas: profile.activityAreas ?? [],
    ...(profile.userId ? { ownerId: profile.userId } : {}), ...(profile.moderation ? { moderation: profile.moderation } : {}), ...trashOf(record),
  };
}

function businessHide(profile: StoredRecord | null) {
  const businessModeration = storedModeration(profile?.body.moderation);
  return businessModeration ? { businessModeration } : {};
}

async function adTarget(record: StoredRecord, tx: Pick<Transaction, "read">): Promise<ModerationTarget | null> {
  const ad = data(record);
  if (!hasCompletedPublication(ad) || ad.deleting) return null;
  const profile = ad.advertiserProfileId ? await tx.read("profile", ad.advertiserProfileId) : null;
  const ownerId = ad.advertiserProfileId ? profile && profileData(profile).userId : ad.userId;
  return {
    title: ad.title, personal: false, areas: [{ categoryId: ad.categoryId, subcategoryId: ad.subcategoryId }],
    ...(ad.advertiserProfileId ? { profileId: ad.advertiserProfileId } : {}),
    ...(ownerId ? { ownerId } : {}), ...(ad.moderation ? { moderation: ad.moderation } : {}), ...businessHide(profile), ...trashOf(profile),
  };
}

/** The content a decision or a report names, whatever its state; `null` when it is gone or was never published. */
export async function readModerationTarget({ kind, id }: { kind: ModerationTargetKind; id: string }, tx: Pick<Transaction, "read">) {
  const record = await tx.read(kind === "ad" ? "ad" : "profile", id);
  const target = record && (kind === "ad" ? await adTarget(record, tx) : businessTarget(record));
  return record && target ? { record, target } : null;
}

export function createClassifiedsModerationStore(persistence: ClassifiedsPersistence): ModerationStore {
  /**
   * The first page makes the commit fail when an ad of the Negócio changes. The others are pinned to its version
   * outside the transaction, whose read limits would otherwise keep a Negócio with many ads from being hidden.
   */
  async function adsOf(tx: Transaction, profileId: string) {
    const query = { kind: "ad" as const, profileId };
    const first = await tx.page(query);
    const rest = first.next ? (await allRecords(persistence, { ...query, after: first.next }, first.version)).items : [];
    return [...first.items, ...rest].map(record => record.id);
  }
  return {
    async change(ref, movesPages, decide) {
      // Hides and restorations move pages. The photos are read outside the transaction, whose read limits a Negócio with many ads would exceed.
      const photos = movesPages ? await publicPhotoPathsOf(persistence, ref) : [];
      const committed = await persistence.transact(null, async (tx) => {
        const [found, ads] = await Promise.all([
          readModerationTarget(ref, tx),
          !movesPages ? [] : ref.kind === "ad" ? [ref.id] : adsOf(tx, ref.id),
        ]);
        const change = decide(found?.target ?? null, ads);
        if (!found || !change) return null;
        const { record } = found;
        const { moderation: _previous, ...body } = record.body;
        tx.put({ ...record, body: asBody(jsonValue({ ...body, ...(change.moderation ? { moderation: change.moderation } : {}) })) });
        return await recordModerationAudit(tx, showing(change.audit, photos));
      });
      return committed.value;
    },
  };
}

const showing = (audit: ModerationAudit, photos: string[]) => (audit.operation === "restore" ? { ...audit, photos } : audit);
const photoList = z.array(z.string()).catch([]);

/** The photos that an administrator put back on the site at or after `since`, by the restorations that name one of `photos`. */
export async function restoredPhotos(persistence: Pick<ClassifiedsPersistence, "page">, since: number, photos: string[]) {
  const query = { kind: "audit", namespace: moderationAuditNamespace, restoredSince: since, photosAnyOf: photos } as const;
  const { items } = await readBusinessCatalogSnapshot(() => allRecords(persistence, query));
  return items.flatMap(({ body }) => photoList.parse(body.photos ?? []));
}

/** The path of every photo the public could open while the target was visible; a Negócio's include those of its ads. */
export async function publicPhotoPathsOf(persistence: ClassifiedsPersistence, { kind, id }: { kind: "business" | "ad"; id: string }) {
  const adPhotos = (records: StoredRecord[]) => records.flatMap(record => visibleAdImages(record.body.images, record.body.withheldPhotos).map(({ path }) => path));
  const record = await persistence.read(kind === "ad" ? "ad" : "profile", id);
  if (!record) return [];
  if (kind === "ad") return adPhotos([record]);
  const { photoPath } = record.body;
  return [...(typeof photoPath === "string" && !withheldOf(record).includes(photoPath) ? [photoPath] : []), ...adPhotos((await allRecords(persistence, { kind: "ad", profileId: id })).items)];
}

/** What a report of the content may mark: an Anúncio's page also shows the photo of who advertises. */
export async function reportablePhotoPathsOf(persistence: ClassifiedsPersistence, ref: { kind: "business" | "ad"; id: string }) {
  const shown = await publicPhotoPathsOf(persistence, ref);
  if (ref.kind !== "ad") return shown;
  const advertiser = (await persistence.read("ad", ref.id))?.body.advertiserProfileId;
  const profile = typeof advertiser === "string" ? await persistence.read("profile", advertiser) : null;
  const photo = profile?.body.photoPath;
  return typeof photo === "string" && !withheldOf(profile!).includes(photo) ? [...shown, photo] : shown;
}

const recordKey = ({ kind, id }: { kind: "business" | "ad"; id: string }) => [kind === "ad" ? "ad" : "profile", id] as const;

/** Names the pending purge that the current hide or retry recorded. */
export async function photoPurgeStart(persistence: ClassifiedsPersistence, target: { kind: "business" | "ad"; id: string }) {
  return storedModeration((await persistence.read(...recordKey(target)))?.body.moderation)?.photoPurge?.startedAt;
}

/** Changes the hide's purge state; `undefined` means that nothing stays cached. Resolves with false when the content is no longer hidden. */
export async function setPhotoPurge(persistence: ClassifiedsPersistence, target: { kind: "business" | "ad"; id: string }, change: (current: ModerationHide["photoPurge"]) => ModerationHide["photoPurge"]) {
  const { value } = await persistence.transact(null, async (tx) => {
    const record = await tx.read(...recordKey(target));
    const stored = storedModeration(record?.body.moderation);
    if (!record || !stored) return false;
    const { photoPurge: current, ...moderation } = stored;
    const photoPurge = change(current);
    if (photoPurge === current) return true;
    tx.put({ ...record, body: asBody(jsonValue({ ...record.body, moderation: { ...moderation, ...(photoPurge ? { photoPurge } : {}) } })) });
    return true;
  });
  return value;
}

const moderationAudit = z.object({
  operation: z.enum(["hide", "restore", "keep", "request_review", "delete", "close_reports", "hide_photos", "restore_photos"]), actorId: z.string(), targetKind: z.enum(["business", "ad"]),
  targetId: z.string(), title: z.string(), reason: z.string(), rule: moderationSchema.shape.rule.optional(), ownerNotified: z.boolean(), noticeWithheld: z.literal(true).optional(), noticeFailed: z.literal(true).optional(), createdAt: z.number(),
});
const claimAudit = z.object({ actorId: z.string(), businessId: z.string(), title: z.string().optional(), outcome: z.enum(["approved", "rejected"]), reason: z.string().optional(), createdAt: z.number() });
const profileDeletionAudit = z.object({ actorId: z.string(), profileId: z.string(), title: z.string().optional(), reason: z.string().optional(), createdAt: z.number(),
  ownerNotified: z.boolean().optional(), noticeWithheld: z.literal(true).optional(), noticeFailed: z.literal(true).optional() });

function historyRecord(record: StoredRecord): AdministrativeHistoryRecord {
  const id = historyId(record.namespace ?? "", record.id);
  if (record.namespace === moderationAuditNamespace) {
    const { createdAt, operation, targetKind, targetId, title, ...audit } = parseStored(moderationAudit, record.body);
    return { ...audit, id, at: createdAt, operation: operation === "delete" ? "delete_ad" : operation, target: { kind: targetKind, id: targetId, title } };
  }
  if (record.namespace === "business_claim_review") {
    const { createdAt, outcome, businessId, title, ...audit } = parseStored(claimAudit, record.body);
    return { ...audit, id, at: createdAt, operation: outcome === "approved" ? "claim_approved" : "claim_rejected", target: { kind: "business", id: businessId, ...(title ? { title } : {}) } };
  }
  const { createdAt, profileId, title, ...audit } = parseStored(profileDeletionAudit, record.body);
  return { ...audit, id, at: createdAt, operation: "delete_profile", target: { kind: "business", id: profileId, ...(title ? { title } : {}) } };
}

/** Moderation, claim reviews and deletions, newest first, from the audits each decision already commits. */
export function createClassifiedsHistorySource(persistence: ClassifiedsPersistence): HistorySource {
  return {
    async read({ after: start, limit }) {
      const records: StoredRecord[] = [];
      let after = start;
      // A page may stop at its byte budget, so only an absent `next` proves the end.
      do {
        const page = await persistence.page({ kind: "audit", administrativeHistory: true, order: "createdDesc", limit: limit - records.length, ...(after ? { after } : {}) });
        records.push(...page.items);
        after = page.next;
      } while (after && records.length < limit);
      return {
        items: records.map(record => ({ record: historyRecord(record), position: JSON.stringify([record.body.createdAt!, record.namespace ?? "", record.id]) })),
        more: after !== undefined,
      };
    },
  };
}
