import { z } from "zod";
import { preservedUntil, reportedContent, type ContentReportStore, type StoredContentReport } from "@tudomacae/advertiser-identity/contentReport";
import { reportCategories, reportCategorySchema } from "@tudomacae/advertiser-identity/reportCategories";
import type { ModerationTargetKind } from "@tudomacae/advertiser-identity/moderation";
import type { ClassifiedsPersistence, RecordQuery, StoredRecord, Transaction } from "@tudomacae/classifieds-persistence";
import { asBody, persistenceLimits } from "@tudomacae/classifieds-persistence/records";
import { readBusinessCatalogSnapshot } from "./classifiedsBusinessCatalog";
import { contentReportNamespace, readModerationTarget, publicPhotoPathsOf, recordModerationAudit, restorations } from "./classifiedsModeration";
import { preserveContent, preservedContentChanges, settlePreservedContent, type OfferingRelease } from "./classifiedsPreservedContent";
import { allRecords, jsonValue, parseStored } from "./classifiedsSupport";

/** An audit, so the hourly expiry deletes a closed report once its `expiresAt` passes. */
const namespace = contentReportNamespace;
const schema = z.object({
  targetKind: z.enum(["business", "ad"]), targetId: z.string(), title: z.string(), category: reportCategorySchema,
  text: z.string(), createdAt: z.number(), reporter: z.object({ accountId: z.string(), name: z.string() }).optional(),
  closed: z.object({ at: z.number(), outcome: z.enum(["kept", "hidden", "removed"]), photos: z.array(z.string()).optional() }).optional(), expiresAt: z.number().optional(),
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
    restorations: (ref, since) => restorations(persistence, ref, since),
    photos: ref => publicPhotoPathsOf(persistence, ref),
    countOpen: () => persistence.countAudits({ namespace, openReports: true }),
    async open() {
      const groups = Map.groupBy(await readOpenReports(persistence), ({ targetKind, targetId }) => `${targetKind}:${targetId}`);
      return (await Promise.all([...groups.values()].map(async (group) => {
        const ref = { kind: group[0]!.targetKind, id: group[0]!.targetId };
        const content = await readModerationTarget(ref, persistence);
        const copies = await readBusinessCatalogSnapshot(() => preservedContentChanges(persistence, ref.kind, content?.record ?? null, release, preserving(group)));
        const changed = [...copies.values()].some(copy => copy.changed);
        return group.map(report => ({ report, ...reportedContent(content?.target ?? null), ...(changed ? { changed: true as const } : {}) }));
      }))).flat();
    },
    async close(ref, ids, decide) {
      return (await persistence.transact(null, async (tx) => {
        const content = await readModerationTarget(ref, tx);
        const records = await reportsAbout(ref, ids, tx);
        const change = decide(content?.target ?? null, records.map(reportOf));
        for (const { id, ...body } of change.reports) tx.put({ ...records.find(record => record.id === id)!, body: asBody(jsonValue(body)) });
        await settleCopies(tx, ref, content?.record ?? null, release, change.reports);
        if (content && change.moderation) tx.put({ ...content.record, body: asBody(jsonValue({ ...content.record.body, moderation: change.moderation })) });
        return change.audit ? await recordModerationAudit(tx, change.audit) : null;
      })).value;
    },
  };
}
