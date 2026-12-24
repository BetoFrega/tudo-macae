import { z } from "zod";
import { reportCategories, reportedContentState, type ContentReportStore, type ReportCategory, type StoredContentReport } from "@tudomacae/advertiser-identity/contentReport";
import type { ModerationTargetKind } from "@tudomacae/advertiser-identity/moderation";
import type { ClassifiedsPersistence, StoredRecord, Transaction } from "@tudomacae/classifieds-persistence";
import { asBody, persistenceLimits } from "@tudomacae/classifieds-persistence/records";
import { readBusinessCatalogSnapshot } from "./classifiedsBusinessCatalog";
import { readModerationTarget, recordModerationAudit, restoredSince } from "./classifiedsModeration";
import { allRecords, jsonValue, parseStored } from "./classifiedsSupport";

/** An audit, so the hourly expiry deletes a closed report once its `expiresAt` passes. */
const namespace = "content_report";
const schema = z.object({
  targetKind: z.enum(["business", "ad"]), targetId: z.string(), title: z.string(), category: z.enum(Object.keys(reportCategories) as [ReportCategory, ...ReportCategory[]]),
  text: z.string(), createdAt: z.number(), reporter: z.object({ accountId: z.string(), name: z.string() }).optional(),
  closed: z.object({ at: z.number(), outcome: z.enum(["kept", "hidden", "removed"]) }).optional(), expiresAt: z.number().optional(),
});
const reportOf = (record: StoredRecord): StoredContentReport => ({ ...parseStored(schema, record.body), id: record.id });

/** Reports are few and leave after 180 days, so every read takes the whole namespace. */
async function reports(persistence: Pick<ClassifiedsPersistence, "page">) {
  return (await readBusinessCatalogSnapshot(() => allRecords(persistence, { kind: "audit", namespace }))).items.map(reportOf);
}
export async function readOpenReports(persistence: Pick<ClassifiedsPersistence, "page">) {
  return (await reports(persistence)).filter(report => !report.closed);
}

async function reportsAbout(ref: { kind: ModerationTargetKind; id: string }, ids: string[], tx: Pick<Transaction, "read">) {
  const records: StoredRecord[] = [];
  for (const id of ids) {
    const record = await tx.read("audit", id, namespace);
    if (record?.body.targetId === ref.id && record.body.targetKind === ref.kind) records.push(record);
  }
  return records;
}

export function createClassifiedsContentReportStore(persistence: ClassifiedsPersistence): ContentReportStore {
  const target = (ref: { kind: ModerationTargetKind; id: string }, tx: Pick<Transaction, "read">) => readModerationTarget(ref, tx).then(found => found?.target ?? null);
  return {
    closeLimit: persistenceLimits.commands - 2,
    async submit(ref, id, create) {
      const { value } = await persistence.transact(null, async (tx) => {
        const stored = await tx.read("audit", id, namespace);
        if (stored) return stored.body;
        const report = create(await target(ref, tx));
        tx.put({ kind: "audit", namespace, id, body: asBody(jsonValue(report)) });
        return null;
      });
      return value && { ...parseStored(schema, value), id };
    },
    ofTarget: async ({ kind, id }) => (await reports(persistence)).filter(report => report.targetKind === kind && report.targetId === id),
    restoredSince: (ref, since) => restoredSince(persistence, ref, since),
    async open() {
      const open = await readOpenReports(persistence);
      const states = new Map(await Promise.all([...new Map(open.map(({ targetKind: kind, targetId: id }) => [`${kind}:${id}`, { kind, id }]))]
        .map(async ([key, ref]) => [key, reportedContentState(await target(ref, persistence))] as const)));
      return open.map(report => ({ report, state: states.get(`${report.targetKind}:${report.targetId}`)! }));
    },
    async close(ref, ids, decide) {
      return (await persistence.transact(null, async (tx) => {
        const content = await readModerationTarget(ref, tx);
        const records = await reportsAbout(ref, ids, tx);
        const change = decide(content?.target ?? null, records.map(reportOf));
        for (const { id, ...body } of change.reports) tx.put({ ...records.find(record => record.id === id)!, body: asBody(jsonValue(body)) });
        if (content && change.moderation) tx.put({ ...content.record, body: asBody(jsonValue({ ...content.record.body, moderation: change.moderation })) });
        return change.audit ? await recordModerationAudit(tx, change.audit) : null;
      })).value;
    },
  };
}
