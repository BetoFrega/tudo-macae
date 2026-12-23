import { randomUUID } from "node:crypto";
import { z } from "zod";
import { reportCategories, type ContentReportStore, type ReportCategory, type StoredContentReport } from "@tudomacae/advertiser-identity/contentReport";
import type { ModerationTarget, ModerationTargetKind } from "@tudomacae/advertiser-identity/moderation";
import type { ClassifiedsPersistence, StoredRecord, Transaction } from "@tudomacae/classifieds-persistence";
import { asBody } from "@tudomacae/classifieds-persistence/records";
import { readModerationTarget, recordModerationAudit } from "./classifiedsModeration";
import { allRecords, jsonValue, parseStored } from "./classifiedsSupport";

/** An audit, so the hourly expiry deletes a closed report once its `expiresAt` passes. */
const namespace = "content_report";
const schema = z.object({
  targetKind: z.enum(["business", "ad"]), targetId: z.string(), title: z.string(), category: z.enum(Object.keys(reportCategories) as [ReportCategory, ...ReportCategory[]]),
  text: z.string(), createdAt: z.number(), reporter: z.object({ accountId: z.string(), name: z.string() }).optional(),
  closed: z.object({ at: z.number(), outcome: z.enum(["kept", "hidden", "removed"]) }).optional(), expiresAt: z.number().optional(),
});
const reportOf = (record: StoredRecord): StoredContentReport => ({ ...parseStored(schema, record.body), id: record.id });
const stateOf = (target: ModerationTarget | null) => (target ? target.moderation ? "hidden" as const : "visible" as const : "removed" as const);

/** Reports are few and leave after 180 days, so every read takes the whole namespace. */
async function reports(persistence: Pick<ClassifiedsPersistence, "page">) {
  return (await allRecords(persistence, { kind: "audit", namespace })).items.map(reportOf);
}
export async function readOpenReports(persistence: Pick<ClassifiedsPersistence, "page">) {
  return (await reports(persistence)).filter(report => !report.closed);
}

export function createClassifiedsContentReportStore(persistence: ClassifiedsPersistence): ContentReportStore {
  const target = (ref: { kind: ModerationTargetKind; id: string }, tx: Pick<Transaction, "read">) => readModerationTarget(ref, tx).then(found => found?.target ?? null);
  return {
    async submit(ref, create) {
      const id = randomUUID();
      await persistence.transact(null, async (tx) => {
        const report = create(await target(ref, tx));
        await tx.read("audit", id, namespace);
        tx.put({ kind: "audit", namespace, id, body: asBody(jsonValue(report)) });
        return null;
      });
    },
    ofTarget: async ({ kind, id }) => (await reports(persistence)).filter(report => report.targetKind === kind && report.targetId === id),
    async open() {
      const open = await readOpenReports(persistence);
      const states = new Map(await Promise.all([...new Map(open.map(({ targetKind: kind, targetId: id }) => [`${kind}:${id}`, { kind, id }]))]
        .map(async ([key, ref]) => [key, stateOf(await target(ref, persistence))] as const)));
      return open.map(report => ({ report, state: states.get(`${report.targetKind}:${report.targetId}`)! }));
    },
    async close(ref, ids, decide) {
      await persistence.transact(null, async (tx) => {
        const content = await target(ref, tx);
        const records: StoredRecord[] = [];
        for (const id of ids) {
          const record = await tx.read("audit", id, namespace);
          if (record?.body.targetId === ref.id && record.body.targetKind === ref.kind) records.push(record);
        }
        const change = decide(content, records.map(reportOf));
        for (const { id, ...body } of change.reports) tx.put({ ...records.find(record => record.id === id)!, body: asBody(jsonValue(body)) });
        await recordModerationAudit(tx, change.audit);
        return null;
      });
    },
  };
}
