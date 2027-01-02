import { z } from "zod";
import type { ContentReport, ContentReportStore, Holding } from "./contentReport";
import { ModerationError, moderationDecisionSchema, type ModerationNotice, type ModerationTargetKind } from "./moderation";

/** Law 15.211/2025 gives two hours; the scheduled run that applies this comes every five minutes. */
export const autoRemovalDelayMs = 105 * 60 * 1000;
export const reportPhotoSchema = z.string().min(1).max(512);
export const restorePhotosSchema = moderationDecisionSchema.extend({ photos: z.array(reportPhotoSchema).min(1).max(1000) });
/** Named in the history when a report takes photos off the site; no account carries it. */
export const reportActorId = "content-report";
/** The owner reads this, so it says neither who reported nor what. */
export const precautionReason = "Retiramos por precaução enquanto a nossa equipe analisa um aviso sobre as fotos.";

export type RestorePhotosInput = z.input<typeof restorePhotosSchema>;
type Reference = { kind: ModerationTargetKind; id: string };
export const removesOnItsOwn = (report: Pick<ContentReport, "category" | "reporter" | "marked" | "closed">) =>
  report.category === "intimate" && report.reporter !== undefined && (report.marked?.length ?? 0) > 0 && !report.closed;

/** Removed photos whose purge is still owed, apart from the reports, which a decision closes. */
export interface PhotoPurgeQueue {
  queuePurge(ref: Reference, photos: string[]): Promise<void>;
  purgeDone(ref: Reference, photos: string[]): Promise<void>;
  queuedPurges(): Promise<(Reference & { photos: string[] })[]>;
}

/** What tells whether an administrator already judged a photo. A commit reads these, so each answer stays small whatever the history. */
export interface JudgedReads {
  /** When this account sent the oldest identified intimate report still kept. */
  reportingSince(accountId: string): Promise<number | undefined>;
  /** Which photos the decisions on intimate reports of this account left on the site, from those that left one of `photos`. */
  keptPhotos(accountId: string, photos: string[]): Promise<string[]>;
  /** The photos that an administrator put back on the site at or after `since`, from the restorations that name one of `photos`. */
  restoredPhotos(since: number, photos: string[]): Promise<string[]>;
}

/** Queued before the purge, so the scheduled run retries one that fails or never answers. */
export async function purgeRemoved(store: PhotoPurgeQueue, purge: (photos: string[]) => Promise<string[]>, ref: Reference, photos: string[]) {
  await store.queuePurge(ref, photos);
  const causes = await purge(photos);
  if (causes.length === 0) await store.purgeDone(ref, photos);
}

/**
 * The photos that a new intimate report of this account no longer takes off the site: an administrator kept or restored
 * them. A Negócio and its ads share photos, so a decision on either counts.
 */
export async function judgedPhotos(store: JudgedReads, accountId: string, photos: string[]) {
  const since = await store.reportingSince(accountId);
  if (since === undefined) return new Set<string>();
  const [kept, restored] = await Promise.all([store.keptPhotos(accountId, photos), store.restoredPhotos(since, photos)]);
  return new Set([...kept, ...restored]);
}

/**
 * What the person hears about the marked photos right after sending: whether any leaves on its own, and which stay
 * because an administrator already judged them, numbered as the form that offered them.
 */
export async function removalOutlook(store: ContentReportStore, ref: Reference, report: Pick<ContentReport, "category" | "reporter" | "marked" | "closed">) {
  if (!removesOnItsOwn(report)) return { scheduled: false, staying: [] };
  const marked = report.marked!;
  const [judged, uploaded, off] = await Promise.all([judgedPhotos(store, report.reporter!.accountId, marked), store.reportablePhotos(ref), store.withheld(ref)]);
  const offered = uploaded.filter(photo => !off.includes(photo));
  const staying = offered.flatMap((path, index) => (marked.includes(path) && judged.has(path) ? [{ number: index + 1, path }] : []));
  return { scheduled: marked.some(photo => !judged.has(photo)), staying };
}

/** What the owner hears about a decision on photos; `undefined` when none left or returned. */
export function photoNotice(ref: Reference, { title, ownerId, reason, remove, show }: { title: string; ownerId: string; reason: string; remove: string[]; show: string[] }): ModerationNotice | undefined {
  if (remove.length === 0 && show.length === 0) return undefined;
  return { audience: "owner", event: remove.length > 0 ? "photos_removed" : "photos_restored", ownerId, title, reason, ...ref };
}

/** The notice to whoever publishes the content that holds the photos, when somebody can be told. */
export function holderNotice(held: Holding | undefined, change: { reason: string; remove: string[]; show: string[] }) {
  return held?.target.ownerId ? photoNotice(held.about, { title: held.target.title, ownerId: held.target.ownerId, ...change }) : undefined;
}

/**
 * Takes off the site the marked photos of identified intimate reports that nobody decided in time, and retries what the
 * CDN kept. One report's failure never holds back the others; the first one is thrown at the end.
 */
export function createDuePhotoRemoval(dependencies: {
  store: ContentReportStore;
  now(): number;
  notifyOwner(notices: ModerationNotice[]): Promise<void>;
  purge(photos: string[]): Promise<string[]>;
}) {
  const { store, now } = dependencies;

  async function apply(report: ContentReport & { id: string }) {
    const ref = { kind: report.targetKind, id: report.targetId };
    const unjudged = async (reads: JudgedReads, photos: string[]) => {
      const judged = await judgedPhotos(reads, report.reporter!.accountId, photos);
      return photos.filter(photo => !judged.has(photo));
    };
    let taken: number | undefined;
    if (report.withheldAt === undefined) {
      const done = await store.withhold(report.id, (reads, off) => unjudged(reads, report.marked!.filter(photo => !off.includes(photo))), (about, target, photos) => ({
        operation: "hide_photos", actorId: reportActorId, targetKind: about.kind, targetId: about.id, title: target.title,
        reason: precautionReason, photos, ownerNotified: target.ownerId !== undefined, at: now(),
      }), now());
      if (!done) return 0;
      taken = done.photos.length;
      const { ownerId, title } = done.target;
      if (ownerId) await dependencies.notifyOwner([{ audience: "owner", event: "photos_removed", ownerId, title, reason: precautionReason, auditId: done.auditId, ...done.about }]);
    }
    await store.withholdPending(report.id, unjudged);
    const off = await store.withheld(ref);
    const photos = report.marked!.filter(photo => off.includes(photo));
    const causes = await dependencies.purge(photos);
    if (causes.length > 0) throw Object.assign(new Error("The CDN still serves a removed photo"), { name: "PhotoPurgeFailed" });
    await store.markPurged(report.id, now());
    return taken ?? photos.length;
  }

  async function retryPurge(ref: Reference, photos: string[]) {
    // A photo back on the site owes no purge.
    const off = await store.withheld(ref);
    const still = photos.filter(photo => off.includes(photo));
    const causes = still.length ? await dependencies.purge(still) : [];
    if (causes.length > 0) throw Object.assign(new Error("The CDN still serves a removed photo"), { name: "PhotoPurgeFailed" });
    await store.purgeDone(ref, photos);
  }

  /**
   * Whether each marked photo of a report that took nothing off is already gone. One read serves every report of a
   * content, and `apply` drops it: reading per report would grow with the square of repeated reports.
   */
  function goneReader() {
    const offByContent = new Map<string, string[]>();
    const key = ({ targetKind, targetId }: ContentReport) => `${targetKind}:${targetId}`;
    return {
      async gone(report: ContentReport) {
        if (report.withheldAt !== undefined) return false;
        const off = offByContent.get(key(report)) ?? await store.withheld({ kind: report.targetKind, id: report.targetId });
        offByContent.set(key(report), off);
        return report.marked!.every(photo => off.includes(photo));
      },
      forget: (report: ContentReport) => offByContent.delete(key(report)),
    };
  }

  return async function removeDuePhotos() {
    // Only the reports are read here: a content that cannot be read must not hold back the removal of another.
    const due = (await store.openReports()).filter(report => removesOnItsOwn(report) && report.purgedAt === undefined && now() - report.createdAt >= autoRemovalDelayMs);
    let removed = 0;
    let failure: unknown;
    const photos = goneReader();
    // One at a time: two reports of one content would otherwise race for the same record.
    for (const report of due) {
      try {
        if (await photos.gone(report)) continue;
        photos.forget(report);
        removed += await apply(report);
      }
      catch (error) {
        failure ??= error;
      }
    }
    for (const { photos, ...ref } of await store.queuedPurges()) {
      try {
        await retryPurge(ref, photos);
      }
      catch (error) {
        failure ??= error;
      }
    }
    if (failure) throw failure;
    return removed;
  };
}

/** The administrator puts removed photos back, which also counts as having judged them. */
export function createPhotoRestoration(dependencies: {
  store: Pick<ContentReportStore, "show">;
  now(): number;
  notifyOwner(notices: ModerationNotice[]): Promise<void>;
}) {
  return async function restorePhotos(actor: { uid: string; admin: boolean }, input: unknown) {
    if (!actor.admin) throw new ModerationError("forbidden");
    const { kind, id, photos, reason } = restorePhotosSchema.parse(input);
    const done = await dependencies.store.show({ kind, id }, photos, (target, shown) => ({
      operation: "restore_photos", actorId: actor.uid, targetKind: kind, targetId: id, title: target.title,
      reason, photos: shown, ownerNotified: target.ownerId !== undefined, at: dependencies.now(),
    }));
    if (!done) throw new ModerationError("changed");
    const { ownerId, title } = done.target;
    if (ownerId) await dependencies.notifyOwner([{ audience: "owner", event: "photos_restored", ownerId, title, reason, auditId: done.auditId, kind, id }]);
    return { restored: true };
  };
}
