import { z } from "zod";
import { preservedUntil, reportedContent, type ContentReportStore, type ReportClosure, type StoredContentReport } from "@tudomacae/advertiser-identity/contentReport";
import type { JudgedReads } from "@tudomacae/advertiser-identity/contentReportPhotos";
import { reportCategories, reportCategorySchema } from "@tudomacae/advertiser-identity/reportCategories";
import type { ModerationTargetKind } from "@tudomacae/advertiser-identity/moderation";
import type { ClassifiedsPersistence, RecordQuery, StoredRecord, Transaction } from "@tudomacae/classifieds-persistence";
import { asBody, persistenceLimits } from "@tudomacae/classifieds-persistence/records";
import { readBusinessCatalogSnapshot } from "./classifiedsBusinessCatalog";
import { contentReportNamespace, readModerationTarget, recordModerationAudit, restoredPhotos } from "./classifiedsModeration";
import { changeWithheld, holderSchema, photoSources, sourcesToChange, type Holder, type PhotoSource } from "./classifiedsReportPhotos";
import { createPhotoPurgeQueue } from "./classifiedsPhotoPurgeQueue";
import { preserveContent, preservedContentChanges, settlePreservedContent, type OfferingRelease } from "./classifiedsPreservedContent";
import { allRecords, jsonValue, parseStored } from "./classifiedsSupport";

/** A content that still holds one of the photos, for a removal whose reported content was deleted. */
async function holding(sources: PhotoSource[], photos: string[], tx: Pick<Transaction, "read">) {
  for (const source of sources.filter(found => found.photos.some(photo => photos.includes(photo)))) {
    const about = { kind: source.kind === "ad" ? "ad" as const : "business" as const, id: source.id };
    const content = await readModerationTarget(about, tx);
    if (content) return { about, target: content.target };
  }
  return null;
}

/** An audit, so the hourly expiry deletes a closed report once its `expiresAt` passes. */
const namespace = contentReportNamespace;
const schema = z.object({
  targetKind: z.enum(["business", "ad"]), targetId: z.string(), title: z.string(), category: reportCategorySchema,
  text: z.string(), createdAt: z.number(), reporter: z.object({ accountId: z.string(), name: z.string() }).optional(),
  marked: z.array(z.string()).optional(), pending: z.array(z.string()).optional(), withheldAt: z.number().optional(), purgedAt: z.number().optional(),
  closed: z.object({ at: z.number(), outcome: z.enum(["kept", "photos", "hidden", "removed"]), kept: z.array(z.string()).optional() }).optional(), expiresAt: z.number().optional(),
  /** The records that held the marked photos when the report arrived; they may leave the content afterwards. */
  holders: z.array(holderSchema).optional(),
});
const reportOf = (record: StoredRecord): StoredContentReport & Pick<z.infer<typeof schema>, "holders"> => ({ ...parseStored(schema, record.body), id: record.id });

/** The closed reports stay until their `expiresAt`, so each read asks only for those it needs. */
async function reports(persistence: Pick<Transaction, "page">, filter: Pick<RecordQuery, "openReports" | "auditedContent" | "reportedBy" | "keptAnyOf">) {
  return (await readBusinessCatalogSnapshot(() => allRecords(persistence, { kind: "audit", namespace, ...filter }))).items.map(reportOf);
}
export const readOpenReports = (persistence: Pick<ClassifiedsPersistence, "page">) => reports(persistence, { openReports: true });

async function reportsAbout(ref: { kind: ModerationTargetKind; id: string }, ids: string[], tx: Pick<Transaction, "read">) {
  const records = await Promise.all(ids.map(id => tx.read("audit", id, namespace)));
  return records.filter(record => record !== null && record.body.targetId === ref.id && record.body.targetKind === ref.kind) as StoredRecord[];
}

const closeLimit = persistenceLimits.commands - 2;
/** The records of photos that one commit changes beside a report and an audit; the rest go in further commits. */
const photoCommands = persistenceLimits.commands - 2;
const chunks = (sources: PhotoSource[], size: number) => Array.from({ length: Math.ceil(sources.length / size) }, (_, index) => sources.slice(index * size, (index + 1) * size));
const intimate = (found: StoredContentReport[]) => found.filter(report => report.category === "intimate");
/**
 * What decides which photos a report still takes off, read through `reader`: the commit that takes them protects what
 * it read. The oldest report is read through `persistence`, outside the read limits of a commit: it only moves later.
 */
const judgedReads = (persistence: Pick<ClassifiedsPersistence, "page">, reader: Pick<Transaction, "page">): JudgedReads => ({
  async reportingSince(accountId) {
    const own = intimate(await reports(persistence, { reportedBy: accountId }));
    return own.length ? Math.min(...own.map(({ createdAt }) => createdAt)) : undefined;
  },
  keptPhotos: async (accountId, photos) => intimate(await reports(reader, { reportedBy: accountId, keptAnyOf: photos })).flatMap(({ closed }) => closed?.kept ?? []),
  restoredPhotos: (since, photos) => restoredPhotos(reader, since, photos),
});
const preserving = (reports: StoredContentReport[]) => reports.filter(report => reportCategories[report.category].preserves).map(report => report.id);

async function settleCopies(tx: Transaction, ref: { kind: ModerationTargetKind }, content: StoredRecord | null, release: OfferingRelease, closed: StoredContentReport[]) {
  const copies = await preservedContentChanges(tx, ref.kind, content, release, preserving(closed));
  for (const report of closed) {
    const found = copies.get(report.id);
    if (found && report.closed) settlePreservedContent(tx, found.copy, preservedUntil(report.closed, found.changed));
  }
}

export function createClassifiedsContentReportStore(persistence: ClassifiedsPersistence, release: OfferingRelease): ContentReportStore {
  const reached = (ref: { kind: ModerationTargetKind; id: string }, marking: { holders?: Holder[] }[] = []) =>
    readBusinessCatalogSnapshot(() => photoSources(persistence, ref, marking.flatMap(({ holders }) => holders ?? [])));
  /** What the page reaches, and what any report of it marked and an owner moved away since. */
  const sources = async (ref: { kind: ModerationTargetKind; id: string }) => reached(ref, await reports(persistence, { auditedContent: ref }));
  const uploaded = async (ref: { kind: ModerationTargetKind; id: string }) => (await sources(ref)).flatMap(source => source.photos);
  const offSite = (found: PhotoSource[]) => found.flatMap(({ photos, withheld }) => photos.filter(photo => withheld.includes(photo)));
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
      const current = await reached(ref);
      const holding = (marked: string[]) => current.filter(source => source.photos.some(photo => marked.includes(photo))).map(({ kind, id }) => holderSchema.parse({ kind, id }));
      const { value } = await persistence.transact(null, async (tx) => {
        const stored = await tx.read("audit", id, namespace);
        if (stored) return stored.body;
        const content = await readModerationTarget(ref, tx);
        const report = create(content?.target ?? null);
        if (content && reportCategories[report.category].preserves) await preserveContent(tx, id, ref.kind, content.record, release, report.createdAt);
        tx.put({ kind: "audit", namespace, id, body: asBody(jsonValue({ ...report, ...(report.marked ? { holders: holding(report.marked) } : {}) })) });
        return null;
      });
      return value && { ...parseStored(schema, value), id };
    },
    ofTarget: ref => reports(persistence, { auditedContent: ref }),
    ...judgedReads(persistence, persistence),
    photos: uploaded,
    reportablePhotos: async ref => (await reached(ref)).filter(source => source.public).flatMap(source => source.photos),
    withheld: async ref => offSite(await sources(ref)),
    async withhold(reportId, choose, audit, at) {
      const found = await persistence.read("audit", reportId, namespace);
      if (!found) return null;
      const { targetKind: kind, targetId: id } = parseStored(schema, found.body);
      const held = await sources({ kind, id });
      return committing(async (tx) => {
        const [stored, content] = await Promise.all([reportIn(tx, reportId), readModerationTarget({ kind, id }, tx)]);
        if (!stored || stored.report.closed || stored.report.withheldAt !== undefined) return null;
        const found = content ? { about: { kind, id }, target: content.target } : await holding(held, stored.report.marked ?? [], tx);
        if (!found) return null;
        const photos = await choose(judgedReads(persistence, tx), held.flatMap(source => source.withheld));
        if (photos.length === 0) return null;
        const [first = [], ...later] = chunks(sourcesToChange(held, photos, []), photoCommands);
        await changeWithheld(tx, first, photos, []);
        const pending = photos.filter(photo => later.flat().some(source => source.photos.includes(photo)));
        tx.put({ ...stored.record, body: asBody(jsonValue({ ...stored.report, withheldAt: at, pending })) });
        return { ...found, photos, auditId: await recordModerationAudit(tx, audit(found.about, found.target, photos)) };
      });
    },
    async withholdPending(reportId, choose) {
      const found = await persistence.read("audit", reportId, namespace);
      if (!found) return;
      const { targetKind: kind, targetId: id } = parseStored(schema, found.body);
      const held = await sources({ kind, id });
      let more = true;
      while (more) more = await committing(async (tx) => {
        const stored = await reportIn(tx, reportId);
        if (!stored?.report.pending?.length || stored.report.closed) return false;
        const photos = await choose(judgedReads(persistence, tx), stored.report.pending);
        const [next = [], ...later] = chunks(sourcesToChange(held, photos, []), photoCommands);
        await changeWithheld(tx, next, photos, []);
        const pending = photos.filter(photo => later.flat().some(source => source.photos.includes(photo)));
        tx.put({ ...stored.record, body: asBody(jsonValue({ ...stored.report, pending })) });
        return pending.length > 0;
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
      const [first = [], ...later] = chunks(sourcesToChange(held, [], shown), photoCommands);
      // The audit goes first, so every photo that returns counts as judged even when a later commit fails.
      const done = await committing(async (tx) => {
        const content = await readModerationTarget(ref, tx);
        if (!content) return null;
        await changeWithheld(tx, first, [], shown);
        return { target: content.target, auditId: await recordModerationAudit(tx, audit(content.target, shown)) };
      });
      if (done) for (const batch of later) await committing(tx => changeWithheld(tx, batch, [], shown));
      return done;
    },
    ...createPhotoPurgeQueue(persistence),
    openReports: () => readOpenReports(persistence),
    countOpen: () => persistence.countAudits({ namespace, openReports: true }),
    async open() {
      const waiting = await reports(persistence, { openReports: true });
      const marking = new Map(waiting.map(report => [report.id, report]));
      const groups = Map.groupBy(waiting, ({ targetKind, targetId }) => `${targetKind}:${targetId}`);
      return (await Promise.all([...groups.values()].map(async (group) => {
        const ref = { kind: group[0]!.targetKind, id: group[0]!.targetId };
        const content = await readModerationTarget(ref, persistence);
        const copies = await readBusinessCatalogSnapshot(() => preservedContentChanges(persistence, ref.kind, content?.record ?? null, release, preserving(group)));
        const changed = [...copies.values()].some(copy => copy.changed);
        const held = await reached(ref, group.map(({ id }) => marking.get(id)!));
        const withheld = offSite(held);
        // A decision refuses a photo that no record holds, so a deleted one is not offered.
        const surviving = new Set(held.flatMap(({ photos }) => photos));
        const decidable = (report: StoredContentReport) => (!report.marked ? report : { ...report, marked: report.marked.filter(photo => surviving.has(photo)) });
        const heir = content ? null : await holding(held, [...surviving].filter(photo => group.some(report => report.marked?.includes(photo))), persistence);
        const heard = reportedContent(content?.target ?? null);
        return group.map(report => ({ report: decidable(report), ...heard, canNotify: heard.canNotify || Boolean(heir?.target.ownerId), withheld, ...(changed ? { changed: true as const } : {}) }));
      }))).flat();
    },
    async close(ref, ids, decide) {
      const held = await sources(ref);
      /** The decision as the transaction reads it; `decide` refuses it when the content or the reports changed. */
      async function decided(tx: Transaction) {
        const content = await readModerationTarget(ref, tx);
        const records = await reportsAbout(ref, ids, tx);
        const found = records.map(reportOf);
        const heir = content ? null : await holding(held, found.flatMap(report => report.marked ?? []), tx);
        const change: ReportClosure = decide(content?.target ?? null, found, heir ?? undefined);
        const changing = sourcesToChange(held, change.remove, change.show);
        const room = persistenceLimits.commands - change.reports.length - preserving(change.reports).length - (change.audit ? 1 : 0);
        return { content, records, change, changing, room };
      }
      // Photos beyond what the decision's commit fits go first, so a failure leaves the reports open.
      const done = new Set<string>();
      let more = true;
      while (more) {
        const batch = await committing(async (tx) => {
          const { change, changing, room } = await decided(tx);
          const waiting = changing.filter(source => !done.has(source.id));
          // The decision's commit keeps one: after a failure, sending it again still finds a photo to change and tells the owner.
          const fitting = waiting.length <= room ? [] : waiting.slice(0, Math.min(photoCommands, waiting.length - 1));
          await changeWithheld(tx, fitting, change.remove, change.show);
          return fitting.map(source => source.id);
        });
        // Only after the commit: a transaction that lost to another write runs again and writes the same records.
        batch.forEach(id => done.add(id));
        more = batch.length > 0;
      }
      return (await persistence.transact(null, async (tx) => {
        const { content, records, change, changing } = await decided(tx);
        for (const { id, ...body } of change.reports) tx.put({ ...records.find(record => record.id === id)!, body: asBody(jsonValue(body)) });
        await settleCopies(tx, ref, content?.record ?? null, release, change.reports);
        await changeWithheld(tx, changing.filter(source => !done.has(source.id)), change.remove, change.show);
        return change.audit ? await recordModerationAudit(tx, change.audit) : null;
      })).value;
    },
  };
}
