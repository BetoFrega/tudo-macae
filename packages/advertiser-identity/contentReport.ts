import { z } from "zod";
import { ModerationError, moderationDecisionSchema, moderationTargetSchema, type ModerationAudit, type ModerationNotice, type ModerationTarget, type ModerationTargetKind } from "./moderation";
import { purgeRemoved, type JudgedReads, type PhotoPurgeQueue, autoRemovalDelayMs, removalOutlook, holderNotice, removesOnItsOwn, reportPhotoSchema, removalsSince } from "./contentReportPhotos";
import { reportCategories, reportCategorySchema, type ReportCategory } from "./reportCategories";

const day = 24 * 60 * 60 * 1000;
export const reportTextLimit = 1000;
/** Only anonymous reports count against it; a refused one tells the person to wait. */
export const reportLimits = { network: { window: 60 * 60, max: 5 } };
/** Privacy Policy, section 6: every report, whatever its category. */
const reportRetentionMs = 180 * day;
/** Law 15.211/2025, article 27, for the copy of the content: six months, whichever months they are. */
const preservedCopyRetentionMs = 184 * day;

export const reportsPerDecision = 100;

const reportSchema = moderationTargetSchema.extend({
  /** One per filled form, so sending it again after a lost answer finds the report instead of repeating it. */
  submissionId: z.uuid(),
  category: reportCategorySchema,
  text: z.string().trim().min(1, "Conte o que aconteceu.").max(reportTextLimit, `Use até ${reportTextLimit} caracteres.`),
  /** The photos the person marked, by path. */
  photos: z.array(reportPhotoSchema).max(100).default([]),
});
export const anonymousReportSchema = reportSchema.refine(({ category }) => !reportCategories[category].ownership, "Para este motivo, envie com seu nome e e-mail.");
export const identifiedReportSchema = reportSchema.extend({ name: z.string().trim().min(1, "Informe seu nome.").max(120, "Use até 120 caracteres no nome.") })
  .refine(({ kind, category }) => kind === "business" || !reportCategories[category].ownership, "Este motivo vale só para Negócios.");
export const closeReportsSchema = moderationDecisionSchema.extend({
  reports: z.array(z.string().min(1).max(128)).min(1).max(reportsPerDecision),
  /** What the administrator saw: the outcome told to people must be the one the button named. */
  state: z.enum(["visible", "hidden", "trashed", "removed"]),
  /** Photos to take off the site; the other marked ones stay on it, or return to it. */
  removePhotos: z.array(reportPhotoSchema).max(1000).default([]),
  /** The law forbids telling the owner. */
  withholdNotice: z.boolean().default(false),
});
export type AnonymousReportInput = z.input<typeof anonymousReportSchema>;
export type IdentifiedReportInput = z.input<typeof identifiedReportSchema>;
export type CloseReportsInput = z.input<typeof closeReportsSchema>;

type Reference = { kind: ModerationTargetKind; id: string };
/** What the decision left on the site; read from the content, never typed by the administrator. */
export type ReportOutcome = "kept" | "photos" | "hidden" | "removed";
export interface ContentReport {
  targetKind: ModerationTargetKind;
  targetId: string;
  title: string;
  category: ReportCategory;
  text: string;
  createdAt: number;
  /** Absent for an anonymous report, even when the browser had a session. */
  reporter?: { accountId: string; name: string };
  marked?: string[] | undefined;
  /** When the marked photos left the site because nobody had decided, and when the CDN stopped serving them. */
  withheldAt?: number | undefined;
  purgedAt?: number | undefined;
  pending?: string[] | undefined;
  /** `kept`: the marked photos that the administrator left on the site. */
  closed?: { at: number; outcome: ReportOutcome; kept?: string[] | undefined };
  /** Set by the decision: an open report never expires. */
  expiresAt?: number;
}
export interface StoredContentReport extends ContentReport { id: string }

/** The owner may take content in the trash back for 30 days. */
export type ReportedContentState = "visible" | "hidden" | "trashed" | "removed";
/** What the public finds: a Negócio takes its ads along when it is hidden or in the trash. One without an active activity area leaves the catalog, yet its advertiser page still shows it. */
export function reportedContentState(target: ModerationTarget | null): ReportedContentState {
  if (target?.moderation || target?.businessModeration) return "hidden";
  if (!target) return "removed";
  return target.trashed ? "trashed" : "visible";
}

export interface ReportedContent {
  state: ReportedContentState;
  /** The content differs from the copy that a report preserved. */
  changed?: true;
  /** Photos that are off the site, by path. */
  withheld: string[];
  /** An owner account would hear the decision. */
  canNotify: boolean;
}
export const reportedContent = (target: ModerationTarget | null): Omit<ReportedContent, "withheld"> =>
  ({ state: reportedContentState(target), canNotify: Boolean(target?.ownerId) });

/** `remove` and `show` are the photos that leave or return with this commit. */
export interface ReportClosure { reports: StoredContentReport[]; remove: string[]; show: string[]; audit?: ModerationAudit }
/** A content that stands for the reported one once that one is deleted, because it still holds a marked photo. */
export interface Holding { about: Reference; target: ModerationTarget }
export interface ContentReportStore extends PhotoPurgeQueue, JudgedReads {
  /** Reads the content and stores the report in one commit, with a copy of the content when the category `preserves` it. Resolves with the report already stored under `id`, if any, and then changes nothing. */
  submit(ref: Reference, id: string, create: (target: ModerationTarget | null) => ContentReport): Promise<StoredContentReport | null>;
  /** Every report of one content still kept, open or closed. */
  ofTarget(ref: Reference): Promise<StoredContentReport[]>;
  /** The paths of the uploaded photos of the content, whether on the site or taken off it; a Negócio's include those of its ads. */
  photos(ref: Reference): Promise<string[]>;
  /** Those of them that a page shows or would show, were they not taken off: all that a report may mark. */
  reportablePhotos(ref: Reference): Promise<string[]>;
  /** Which of these photos are off the site. */
  withheld(ref: Reference): Promise<string[]>;
  countOpen(): Promise<number>;
  /** Every open report, without reading any content. */
  openReports(): Promise<StoredContentReport[]>;
  /** Every open report, with what its content is now. */
  open(): Promise<({ report: StoredContentReport } & ReportedContent)[]>;
  /** Takes off the site what `choose` leaves, for one open report, with its `withheldAt` and an audit. Resolves with `null` when it was decided, already did it, or nothing holds the photos. */
  withhold(reportId: string, choose: (reads: JudgedReads, off: string[]) => Promise<string[]>, audit: (about: Reference, target: ModerationTarget, photos: string[]) => ModerationAudit, at: number): Promise<(Holding & { photos: string[]; auditId: string }) | null>;
  /** Takes off what one commit of `withhold` did not fit; `choose` drops what was judged meanwhile. */
  withholdPending(reportId: string, choose: (reads: JudgedReads, pending: string[]) => Promise<string[]>): Promise<void>;
  markPurged(reportId: string, at: number): Promise<void>;
  /** Puts photos back on the site, with an audit, in one commit. Resolves with `null` when none of them was off it. */
  show(ref: Reference, photos: string[], audit: (target: ModerationTarget, shown: string[]) => ModerationAudit): Promise<{ target: ModerationTarget; auditId: string } | null>;
  /** One batch per `close`, and every report of the content. */
  closeBatches(ref: Reference, ids: string[]): Promise<{ batches: string[][]; reports: StoredContentReport[] }>;
  /** Replaces the named reports, settles their copies as `preservedUntil` says, and changes the photos and writes the audit when given, in one commit. Resolves with the audit's history id. */
  close(ref: Reference, ids: string[], decide: (target: ModerationTarget | null, reports: StoredContentReport[], heir?: Holding) => ReportClosure): Promise<string | null>;
}
export type ContentReportNotice = Reference & { title: string } & (
  | { event: "urgent"; category: ReportCategory; /** Marked photos leave on their own if nobody decides. */ scheduled: boolean }
  | { event: "received"; accountId: string; scheduled: boolean; /** Marked photos that an earlier decision keeps on the site. */ staying: string[] }
  | { event: "decided"; accountId: string; outcome: ReportOutcome; reason: string }
);
export interface OpenReportGroup extends Reference, ReportedContent {
  title: string;
  reports: { id: string; category: ReportCategory; text: string; createdAt: number; marked: string[]; decideBy?: number; removesAt?: number; reporter?: { name: string; email?: string } }[];
}

const decideBy = ({ category, createdAt }: Pick<ContentReport, "category" | "createdAt">) => {
  const limit = reportCategories[category].decideWithinMs;
  return limit === undefined ? undefined : createdAt + limit;
};

function openReport(report: StoredContentReport, email: string | undefined): OpenReportGroup["reports"][number] {
  const { id, category, text, createdAt, reporter, marked = [] } = report;
  const deadline = decideBy(report);
  const leaves = removesOnItsOwn(report) && report.withheldAt === undefined;
  return {
    id, category, text, createdAt, marked, ...(deadline === undefined ? {} : { decideBy: deadline }), ...(leaves ? { removesAt: createdAt + autoRemovalDelayMs } : {}),
    ...(reporter ? { reporter: { name: reporter.name, ...(email ? { email } : {}) } } : {}),
  };
}

/** Content with a deadline first, then the oldest report. */
function groupOpen(entries: Awaited<ReturnType<ContentReportStore["open"]>>, emails: Map<string, { email: string }>): OpenReportGroup[] {
  const groups = new Map<string, OpenReportGroup>();
  for (const { report, ...content } of entries.toSorted((left, right) => left.report.createdAt - right.report.createdAt)) {
    const key = `${report.targetKind}:${report.targetId}`;
    const group = groups.get(key) ?? { kind: report.targetKind, id: report.targetId, title: report.title, ...content, reports: [] };
    group.reports.push(openReport(report, report.reporter && emails.get(report.reporter.accountId)?.email));
    groups.set(key, group);
  }
  const deadline = (group: OpenReportGroup) => Math.min(...group.reports.map(report => report.decideBy ?? Infinity));
  return [...groups.values()].sort((left, right) => (deadline(left) === deadline(right) ? 0 : deadline(left) - deadline(right)));
}

function receivedNotices(content: Reference & { title: string }, category: ReportCategory, accountId: string | undefined, scheduled: boolean, staying: string[]): ContentReportNotice[] {
  return [
    ...(reportCategories[category].urgent ? [{ ...content, event: "urgent" as const, category, scheduled }] : []),
    ...(accountId ? [{ ...content, event: "received" as const, accountId, scheduled, staying }] : []),
  ];
}

const sameMarks = (stored: string[], sent: string[]) => sent.length === stored.length && sent.every(photo => stored.includes(photo));

const isSameReport = (stored: StoredContentReport, { kind, id, category, text, photos }: z.output<typeof anonymousReportSchema>, accountId: string | undefined) =>
  !stored.closed && stored.targetKind === kind && stored.targetId === id && stored.category === category && stored.text === text && stored.reporter?.accountId === accountId
  && sameMarks(stored.marked ?? [], photos);

/** The photos that a report marks: only uploaded ones, and an identified intimate report names which. */
function marks(sent: string[], uploaded: string[], namesPhotos: boolean) {
  const marked = [...new Set(sent)];
  if (marked.some(photo => !uploaded.includes(photo))) throw new ModerationError("changed");
  if (namesPhotos && uploaded.length > 0 && marked.length === 0) throw new ModerationError("unmarked");
  return marked;
}

const closed = (report: StoredContentReport, at: number, outcome: ReportOutcome, removed: Set<string>): StoredContentReport =>
  ({ ...report, closed: { at, outcome, ...(report.marked ? { kept: report.marked.filter(photo => !removed.has(photo)) } : {}) }, expiresAt: at + reportRetentionMs });

/** How long the copy of reported content outlives its decision. Only content found fit for the site and unchanged since the report keeps none: otherwise the administrator judged something else. */
export const preservedUntil = (closed: NonNullable<ContentReport["closed"]>, changed: boolean) => (closed.outcome === "kept" && !changed ? undefined : closed.at + preservedCopyRetentionMs);

const outcomeOf = (state: ReportedContentState, removed: Set<string>): ReportOutcome => {
  if (state === "visible") return removed.size > 0 ? "photos" : "kept";
  return state === "hidden" ? "hidden" : "removed";
};

/**
 * Anyone may report a public Negócio or Anúncio. An anonymous report gets no answer; an identified one is the formal
 * notification of Decree 8.771, articles 16-D and 16-E, and gets a receipt and the decision. A report takes nothing off
 * the site, except an identified one about intimate images: its marked photos leave if nobody decides in time.
 */
export function createContentReports(dependencies: {
  store: ContentReportStore;
  now(): number;
  released(): Promise<boolean>;
  /** Spends one anonymous submission of the visitor's network; false when none is left. */
  admit(): Promise<boolean>;
  accounts(ids: string[]): Promise<Map<string, { email: string }>>;
  notify(notices: ContentReportNotice[]): Promise<void>;
  notifyOwner(notices: ModerationNotice[]): Promise<void>;
  /** Removes what the image CDN still serves of these photos; resolves with the causes of what it could not remove. */
  purge(photos: string[]): Promise<string[]>;
}) {
  const { store, now } = dependencies;

  async function submit(value: z.output<typeof anonymousReportSchema>, reporter?: { accountId: string; name: string }): Promise<{ scheduled: boolean; staying?: number[] }> {
    const { category, text, kind, id, submissionId } = value;
    const ref = { kind, id };
    const accountId = reporter?.accountId;
    if (!await dependencies.released()) throw new ModerationError("unavailable");
    if (!accountId && !await dependencies.admit()) throw new ModerationError("limit");
    const marked = marks(value.photos, await store.reportablePhotos(ref), reporter !== undefined && category === "intimate");
    let created: ContentReport | undefined;
    const repeated = await store.submit(ref, submissionId, (target) => {
      if (!target || target.personal || reportedContentState(target) !== "visible") throw new ModerationError("not-found");
      return created = { targetKind: kind, targetId: id, title: target.title, category, text, createdAt: now(), ...(marked.length ? { marked } : {}), ...(reporter ? { reporter } : {}) };
    });
    if (repeated && !isSameReport(repeated, value, accountId)) throw new ModerationError("changed");
    const report = repeated ?? created!;
    const { scheduled, staying } = await removalOutlook(store, ref, report);
    // A repeat means that the first answer never arrived, and its notices may have been lost with it: a second e-mail costs less than none.
    await dependencies.notify(receivedNotices({ ...ref, title: report.title }, category, accountId, scheduled, staying.map(({ path }) => path)));
    return { scheduled, ...(staying.length ? { staying: staying.map(({ number }) => number) } : {}) };
  }

  return {
    submitAnonymous: async (input: unknown) => submit(anonymousReportSchema.parse(input)),
    async submitIdentified(actor: { uid: string; emailVerified?: boolean }, input: unknown) {
      if (actor.emailVerified !== true) throw new ModerationError("unverified");
      const { name, ...value } = identifiedReportSchema.parse(input);
      return submit(value, { accountId: actor.uid, name });
    },
    /** The caller of these two reads has already required an administrator. */
    countOpen: () => store.countOpen(),
    async listOpen(): Promise<OpenReportGroup[]> {
      const entries = await store.open();
      const ids = new Set(entries.flatMap(({ report }) => (report.reporter ? [report.reporter.accountId] : [])));
      return groupOpen(entries, ids.size ? await dependencies.accounts([...ids]) : new Map());
    },
    /** Ends the named reports with what the content is now: the administrator hides it first, or keeps it, and says which photos leave. A failure midway leaves the later reports open. */
    async close(actor: { uid: string; admin: boolean }, input: unknown): Promise<{ closed: number }> {
      if (!actor.admin) throw new ModerationError("forbidden");
      const { reports: ids, reason, state: shown, removePhotos, withholdNotice, kind, id } = closeReportsSchema.parse(input);
      const ref = { kind, id };
      const at = now();
      const removed = new Set(removePhotos);
      const outcome = outcomeOf(shown, removed);
      // Reports before `off`: a removal in between is seen.
      const { batches, reports: before } = await store.closeBatches(ref, ids);
      const removedSince = removalsSince(before);
      const [photos, off] = await Promise.all([store.photos(ref), store.withheld(ref)]);
      if (removePhotos.some(photo => !photos.includes(photo))) throw new ModerationError("changed");
      const told = new Map<string, ContentReportNotice>();
      const ownerNotices: ModerationNotice[] = [];
      const marked = new Set<string>();

      /** What one commit changes; the first one carries the photos, the audit and the owner's notice. */
      function closure(target: ModerationTarget | null, reports: StoredContentReport[], expected: number, first: boolean, heir?: Holding) {
        const open = reports.filter(report => !report.closed);
        if (reportedContentState(target) !== shown || open.length !== expected || removedSince(open)) throw new ModerationError("changed");
        const title = target?.title ?? reports[0]!.title;
        const accounts = reports.flatMap(report => (report.reporter ? [report.reporter.accountId] : []));
        const closedReports = reports.map(report => closed(report, at, outcome, removed));
        if (!first) return { accounts, title, ownerNotice: undefined, change: { reports: closedReports, remove: [], show: [] } };
        reports.forEach(report => report.marked?.forEach(photo => marked.add(photo)));
        const show = off.filter(photo => marked.has(photo) && !removed.has(photo));
        const remove = removePhotos.filter(photo => !off.includes(photo));
        const ownerNotice = withholdNotice ? undefined : holderNotice(target ? { about: ref, target } : heir, { reason, remove, show });
        const audit: ModerationAudit = { operation: "close_reports", actorId: actor.uid, targetKind: kind, targetId: id, title, reason, ownerNotified: ownerNotice !== undefined, ...(withholdNotice ? { noticeWithheld: true } : {}), at };
        return { accounts, title, ownerNotice, change: { reports: closedReports, remove, show, audit } };
      }

      async function closeSome(some: string[], first: boolean) {
        let committed: { accounts: string[]; title: string; ownerNotice: ModerationNotice | undefined } | undefined;
        const auditId = await store.close(ref, some, (target, reports, heir) => {
          const decision = closure(target, reports, some.length, first, heir);
          committed = decision;
          return decision.change;
        });
        const { accounts, title, ownerNotice } = committed!;
        for (const accountId of accounts) told.set(accountId, { ...ref, title, event: "decided", accountId, outcome, reason });
        if (ownerNotice) ownerNotices.push({ ...ownerNotice, ...(auditId ? { auditId } : {}) });
      }
      try {
        // Only the first commit returns photos, so several commits need what any of their reports marked.
        if (batches.length > 1) for (const report of before) if (ids.includes(report.id)) report.marked?.forEach(photo => marked.add(photo));
        for (const [index, batch] of batches.entries()) await closeSome(batch, index === 0);
      }
      finally {
        await Promise.all([dependencies.notify([...told.values()]), dependencies.notifyOwner(ownerNotices), ...(removed.size ? [purgeRemoved(store, dependencies.purge, ref, removePhotos)] : [])]);
      }
      return { closed: ids.length };
    },
  };
}
