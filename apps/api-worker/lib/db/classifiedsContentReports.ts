import { z } from "zod";
import { preservedUntil, reportedContent, type ContentReportStore, type StoredContentReport } from "@tudomacae/advertiser-identity/contentReport";
import { reportCategories, reportCategorySchema } from "@tudomacae/advertiser-identity/reportCategories";
import type { ModerationTargetKind } from "@tudomacae/advertiser-identity/moderation";
import type { ClassifiedsPersistence, RecordQuery, StoredRecord, Transaction } from "@tudomacae/classifieds-persistence";
import { asBody, persistenceLimits } from "@tudomacae/classifieds-persistence/records";
import { readBusinessCatalogSnapshot } from "./classifiedsBusinessCatalog";
import { contentReportNamespace, readModerationTarget, recordModerationAudit, restoredPhotos } from "./classifiedsModeration";
import { changeWithheld, photoSources } from "./classifiedsReportPhotos";
import { preserveContent, preservedContentChanges, settlePreservedContent, type OfferingRelease } from "./classifiedsPreservedContent";
import { allRecords, jsonValue, parseStored } from "./classifiedsSupport";

/** An audit, so the hourly expiry deletes a closed report once its `expiresAt` passes. */
const namespace = contentReportNamespace;
const schema = z.object({
  targetKind: z.enum(["business", "ad"]), targetId: z.string(), title: z.string(), category: reportCategorySchema,
  text: z.string(), createdAt: z.number(), reporter: z.object({ accountId: z.string(), name: z.string() }).optional(),
  marked: z.array(z.string()).optional(), withheldAt: z.number().optional(), purgedAt: z.number().optional(),
  closed: z.object({ at: z.number(), outcome: z.enum(["kept", "photos", "hidden", "removed"]), kept: z.array(z.string()).optional() }).optional(), expiresAt: z.number().optional(),
});
const reportOf = (record: StoredRecord): StoredContentReport => ({ ...parseStored(schema, record.body), id: record.id });

/** The closed reports stay until their `expiresAt`, so each read asks only for those it needs. */
async function reports(persistence: Pick<ClassifiedsPersistence, "page">, filter: Pick<RecordQuery, "openReports" | "auditedContent">) {
  return (await readBusinessCatalogSnapshot(() => allRecords(persistence, { kind: "audit", namespace, ...filter }))).items.map(reportOf);
}
export const readOpenReports = (persistence: Pick<ClassifiedsPersistence, "page">) => reports(persistence, { openReports: true });

async function reportsAbout(ref: { kind: ModerationTargetKind; id: string }, ids: string[], tx: Pick<Transaction, "read">) {
  const records = await Promise.all(ids.map(id => tx.read("audit", id, namespace)));
  return records.filter(record => record !== null && record.body.targetId === ref.id && record.body.targetKind === ref.kind) as StoredRecord[];
}

const closeLimit = persistenceLimits.commands - 2;
const preserving = (reports: StoredContentReport[]) => reports.filter(report => reportCategories[report.category].preserves).map(report => report.id);

async function settleCopies(tx: Transaction, ref: { kind: ModerationTargetKind }, content: StoredRecord | null, release: OfferingRelease, closed: StoredContentReport[]) {
  const copies = await preservedContentChanges(tx, ref.kind, content, release, preserving(closed));
  for (const report of closed) {
    const found = copies.get(report.id);
    if (found && report.closed) settlePreservedContent(tx, found.copy, preservedUntil(report.closed, found.changed));
  }
}

export function createClassifiedsContentReportStore(persistence: ClassifiedsPersistence, release: OfferingRelease): ContentReportStore {
  const sources = (ref: { kind: ModerationTargetKind; id: string }) => readBusinessCatalogSnapshot(() => photoSources(persistence, ref));
  const uploaded = async (ref: { kind: ModerationTargetKind; id: string }) => (await sources(ref)).flatMap(source => source.photos);
  const offSite = async (ref: { kind: ModerationTargetKind; id: string }) => (await sources(ref)).flatMap(({ photos, withheld }) => photos.filter(photo => withheld.includes(photo)));
  /** Commits what `change` wrote and resolves with what it decided, which need not be stored data. */
  async function committing<Result>(change: (tx: Transaction) => Promise<Result>) {
    let outcome: { value: Result } | undefined;
    await persistence.transact(null, async (tx) => {
      outcome = { value: await change(tx) };
      return null;
    });
    return outcome!.value;
  }
  /** One stored report, read inside a transaction. */
  async function reportIn(tx: Transaction, id: string) {
    const record = await tx.read("audit", id, namespace);
    return record && { record, report: parseStored(schema, record.body) };
  }
  return {
    async closeBatches(ref, ids) {
      const copied = new Set(preserving(await reports(persistence, { auditedContent: ref })));
      const [large, small] = [ids.filter(id => copied.has(id)), ids.filter(id => !copied.has(id))];
      return [
        // Two copies, the catalog and the ads could exceed the bytes that one commit may read.
        ...large.map(id => [id]),
        // The hide and the audit share the first commit with the reports.
        ...Array.from({ length: Math.ceil(small.length / closeLimit) }, (_, index) => small.slice(index * closeLimit, (index + 1) * closeLimit)),
      ];
    },
    async submit(ref, id, create) {
      const { value } = await persistence.transact(null, async (tx) => {
        const stored = await tx.read("audit", id, namespace);
        if (stored) return stored.body;
        const content = await readModerationTarget(ref, tx);
        const report = create(content?.target ?? null);
        if (content && reportCategories[report.category].preserves) await preserveContent(tx, id, ref.kind, content.record, release, report.createdAt);
        tx.put({ kind: "audit", namespace, id, body: asBody(jsonValue(report)) });
        return null;
      });
      return value && { ...parseStored(schema, value), id };
    },
    ofTarget: ref => reports(persistence, { auditedContent: ref }),
    restoredPhotos: (ref, since) => restoredPhotos(persistence, ref, since),
    photos: uploaded,
    withheld: offSite,
    async withhold(reportId, photos, audit, at) {
      const found = await persistence.read("audit", reportId, namespace);
      if (!found) return null;
      const { targetKind: kind, targetId: id } = parseStored(schema, found.body);
      const held = await sources({ kind, id });
      return committing(async (tx) => {
        const [stored, content] = await Promise.all([reportIn(tx, reportId), readModerationTarget({ kind, id }, tx)]);
        if (!stored || stored.report.closed || stored.report.withheldAt !== undefined || !content) return null;
        await changeWithheld(tx, held, photos, []);
        tx.put({ ...stored.record, body: asBody(jsonValue({ ...stored.report, withheldAt: at })) });
        return { target: content.target, auditId: await recordModerationAudit(tx, audit(content.target)) };
      });
    },
    async markPurged(reportId, at) {
      await persistence.transact(null, async (tx) => {
        const stored = await reportIn(tx, reportId);
        if (stored) tx.put({ ...stored.record, body: asBody(jsonValue({ ...stored.report, purgedAt: at })) });
        return null;
      });
    },
    async show(ref, photos, audit) {
      const held = await sources(ref);
      const off = new Set(held.flatMap(({ withheld }) => withheld));
      const shown = photos.filter(photo => off.has(photo));
      if (shown.length === 0) return null;
      return committing(async (tx) => {
        const content = await readModerationTarget(ref, tx);
        if (!content) return null;
        await changeWithheld(tx, held, [], shown);
        return { target: content.target, auditId: await recordModerationAudit(tx, audit(content.target, shown)) };
      });
    },
    countOpen: () => persistence.countAudits({ namespace, openReports: true }),
    async open() {
      const groups = Map.groupBy(await readOpenReports(persistence), ({ targetKind, targetId }) => `${targetKind}:${targetId}`);
      return (await Promise.all([...groups.values()].map(async (group) => {
        const ref = { kind: group[0]!.targetKind, id: group[0]!.targetId };
        const content = await readModerationTarget(ref, persistence);
        const copies = await readBusinessCatalogSnapshot(() => preservedContentChanges(persistence, ref.kind, content?.record ?? null, release, preserving(group)));
        const changed = [...copies.values()].some(copy => copy.changed);
        const withheld = await offSite(ref);
        return group.map(report => ({ report, ...reportedContent(content?.target ?? null), withheld, ...(changed ? { changed: true as const } : {}) }));
      }))).flat();
    },
    async close(ref, ids, decide) {
      const held = await sources(ref);
      return (await persistence.transact(null, async (tx) => {
        const content = await readModerationTarget(ref, tx);
        const records = await reportsAbout(ref, ids, tx);
        const change = decide(content?.target ?? null, records.map(reportOf));
        for (const { id, ...body } of change.reports) tx.put({ ...records.find(record => record.id === id)!, body: asBody(jsonValue(body)) });
        await settleCopies(tx, ref, content?.record ?? null, release, change.reports);
        await changeWithheld(tx, held, change.remove, change.show);
        return change.audit ? await recordModerationAudit(tx, change.audit) : null;
      })).value;
    },
  };
}
