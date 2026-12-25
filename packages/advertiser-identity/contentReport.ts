import { z } from "zod";
import type { ModerationHide, ModerationRule } from "@tudomacae/ads/types";
import { isHideConcealed, ModerationError, moderationDecisionSchema, moderationHideSchema, moderationTargetSchema, type ModerationAudit, type ModerationNotice, type ModerationResult, type ModerationTarget, type ModerationTargetKind, type PreventiveHide } from "./moderation";

export type ReportCategory = "fraud" | "prohibited" | "incorrect" | "spam" | "other" | "intimate" | "violence_against_women" | "child_safety";
interface ReportCategoryRule {
  label: string;
  /** Administrators hear at once, besides finding it in the daily digest. */
  urgent: boolean;
  /** The legal deadline to decide, counted from the report. */
  decideWithinMs?: number;
  /** Law 15.211/2025, article 27, has the content itself kept for the authorities. */
  preserves?: true;
}
const hour = 60 * 60 * 1000;
const day = 24 * hour;
/** Deadlines: Decree 12.976/2026, article 7 (intimate images) and article 12 (violence against women). */
export const reportCategories: Record<ReportCategory, ReportCategoryRule> = {
  fraud: { label: "Suspeita de golpe", urgent: true },
  prohibited: { label: "Produto proibido ou conteúdo impróprio", urgent: false },
  incorrect: { label: "Informação errada ou desatualizada", urgent: false },
  spam: { label: "Propaganda repetida", urgent: false },
  other: { label: "Outro problema", urgent: false },
  intimate: { label: "Imagem íntima publicada sem autorização", urgent: true, decideWithinMs: 2 * hour },
  violence_against_women: { label: "Violência contra a mulher", urgent: true, decideWithinMs: 24 * hour },
  child_safety: { label: "Exploração ou abuso de criança ou adolescente", urgent: true, preserves: true },
};
export const reportCategorySchema = z.enum(Object.keys(reportCategories) as [ReportCategory, ...ReportCategory[]], "Escolha o que aconteceu.");
export const reportTextLimit = 1000;
/** Refused submissions tell the person to wait; the network limit is all that holds back anonymous abuse. */
export const reportLimits = { account: { window: 24 * 60 * 60, max: 10 }, network: { window: 60 * 60, max: 5 } };
/** Privacy Policy, section 6: every report, whatever its category. */
const reportRetentionMs = 180 * day;
/** Law 15.211/2025, article 27, for the copy of the content: six months, whichever months they are. */
const preservedCopyRetentionMs = 184 * day;

export const reportsPerDecision = 100;

export const anonymousReportSchema = moderationTargetSchema.extend({
  /** One per filled form, so sending it again after a lost answer finds the report instead of repeating it. */
  submissionId: z.uuid(),
  category: reportCategorySchema,
  text: z.string().trim().min(1, "Conte o que aconteceu.").max(reportTextLimit, `Use até ${reportTextLimit} caracteres.`),
});
export const identifiedReportSchema = anonymousReportSchema.extend({ name: z.string().trim().min(1, "Informe seu nome.").max(120, "Use até 120 caracteres no nome.") });
export const closeReportsSchema = moderationDecisionSchema.extend({
  reports: z.array(z.string().min(1).max(128)).min(1).max(reportsPerDecision),
  /** What the administrator saw: the outcome told to people must be the one the button named. */
  state: z.enum(["visible", "hidden", "trashed", "removed"]),
  /** Settles a hide that a report caused; required when there is one, because its rule and its notice were nobody's choice. */
  hide: moderationHideSchema.pick({ rule: true, withholdNotice: true }).extend({ /** The review request that the administrator read, by its time. */ reviewedAt: z.number().optional() }).optional(),
});
export type AnonymousReportInput = z.input<typeof anonymousReportSchema>;
export type IdentifiedReportInput = z.input<typeof identifiedReportSchema>;
type HideChoice = NonNullable<z.output<typeof closeReportsSchema>["hide"]>;
export type CloseReportsInput = z.input<typeof closeReportsSchema>;

type Reference = { kind: ModerationTargetKind; id: string };
/** What the decision left on the site; read from the content, never typed by the administrator. */
export type ReportOutcome = "kept" | "hidden" | "removed";
export interface ContentReport {
  targetKind: ModerationTargetKind;
  targetId: string;
  title: string;
  category: ReportCategory;
  text: string;
  createdAt: number;
  /** Absent for an anonymous report, even when the browser had a session. */
  reporter?: { accountId: string; name: string };
  closed?: { at: number; outcome: ReportOutcome };
  /** Set by the decision: an open report never expires. */
  expiresAt?: number;
}
export interface StoredContentReport extends ContentReport { id: string }

/** The owner may take content in the trash back for 30 days. */
export type ReportedContentState = "visible" | "hidden" | "trashed" | "removed";
/** What the public finds: a Negócio takes its ads along when it is hidden or in the trash. */
export function reportedContentState(target: ModerationTarget | null): ReportedContentState {
  if (target?.moderation || target?.businessModeration) return "hidden";
  if (!target) return "removed";
  return target.trashed ? "trashed" : "visible";
}

export interface ReportedContent {
  state: ReportedContentState;
  /** The content differs from the copy that a report preserved. */
  changed?: true;
  /** The hide that a report caused and no administrator has decided on. `canNotify`: an owner would hear the decision. `review`: the owner contested the hide, and the decision answers it. */
  preventive?: { rule: ModerationRule; canNotify: boolean; review?: { requestedAt: number; message: string } };
}
export function reportedContent(target: ModerationTarget | null): ReportedContent {
  const state = reportedContentState(target);
  if (!target?.moderation?.preventive) return { state };
  const { rule, review } = target.moderation;
  return { state, preventive: { rule, ...(review ? { review } : {}), canNotify: Boolean(target.ownerId) && !isHideConcealed(target.moderation, target.businessModeration) } };
}

export interface ReportClosure { reports: StoredContentReport[]; moderation?: ModerationHide; audit?: ModerationAudit }
export interface ContentReportStore {
  /** Reads the content and stores the report in one commit, with a copy of the content when the category `preserves` it. Resolves with the report already stored under `id`, if any, and then changes nothing. */
  submit(ref: Reference, id: string, create: (target: ModerationTarget | null) => ContentReport): Promise<StoredContentReport | null>;
  /** Every report of one content still kept, open or closed. */
  ofTarget(ref: Reference): Promise<StoredContentReport[]>;
  /** Whether an administrator put the content back on the site at or after `since`. */
  restoredSince(ref: Reference, since: number): Promise<boolean>;
  countOpen(): Promise<number>;
  open(): Promise<({ report: StoredContentReport } & ReportedContent)[]>;
  /** Splits the reports into what one `close` accepts each. */
  closeBatches(ref: Reference, ids: string[]): Promise<string[][]>;
  /** Replaces the named reports, settles their copies as `preservedUntil` says, and replaces the hide and the audit when given, in one commit. Resolves with the audit's history id. */
  close(ref: Reference, ids: string[], decide: (target: ModerationTarget | null, reports: StoredContentReport[]) => ReportClosure): Promise<string | null>;
}
export type ContentReportNotice = Reference & { title: string } & (
  | { event: "urgent"; category: ReportCategory; hidden: boolean; /** The immediate hide was due and did not happen. */ hideFailed?: true }
  | { event: "received"; accountId: string }
  | { event: "decided"; accountId: string; outcome: ReportOutcome; reason: string }
);
export interface OpenReportGroup extends Reference, ReportedContent {
  title: string;
  reports: { id: string; category: ReportCategory; text: string; createdAt: number; decideBy?: number; reporter?: { name: string; email?: string } }[];
}

const decideBy = ({ category, createdAt }: Pick<ContentReport, "category" | "createdAt">) => {
  const limit = reportCategories[category].decideWithinMs;
  return limit === undefined ? undefined : createdAt + limit;
};

/** Content with a deadline first, then the oldest report. */
function groupOpen(entries: Awaited<ReturnType<ContentReportStore["open"]>>, emails: Map<string, { email: string }>): OpenReportGroup[] {
  const groups = new Map<string, OpenReportGroup>();
  for (const { report, ...content } of entries.toSorted((left, right) => left.report.createdAt - right.report.createdAt)) {
    const key = `${report.targetKind}:${report.targetId}`;
    const group = groups.get(key) ?? { kind: report.targetKind, id: report.targetId, title: report.title, ...content, reports: [] };
    const deadline = decideBy(report);
    const email = report.reporter && emails.get(report.reporter.accountId)?.email;
    group.reports.push({
      id: report.id, category: report.category, text: report.text, createdAt: report.createdAt, ...(deadline === undefined ? {} : { decideBy: deadline }),
      ...(report.reporter ? { reporter: { name: report.reporter.name, ...(email ? { email } : {}) } } : {}),
    });
    groups.set(key, group);
  }
  const deadline = (group: OpenReportGroup) => Math.min(...group.reports.map(report => report.decideBy ?? Infinity));
  return [...groups.values()].sort((left, right) => (deadline(left) === deadline(right) ? 0 : deadline(left) - deadline(right)));
}

function receivedNotices(content: Reference & { title: string }, category: ReportCategory, accountId: string | undefined, hiding: { hidden: boolean; hideFailed?: true }): ContentReportNotice[] {
  return [
    ...(reportCategories[category].urgent ? [{ ...content, event: "urgent" as const, category, ...hiding }] : []),
    ...(accountId ? [{ ...content, event: "received" as const, accountId }] : []),
  ];
}

const isSameReport = (stored: StoredContentReport, { kind, id, category, text }: z.output<typeof anonymousReportSchema>, accountId: string | undefined) =>
  !stored.closed && stored.targetKind === kind && stored.targetId === id && stored.category === category && stored.text === text && stored.reporter?.accountId === accountId;

const closed = (report: StoredContentReport, at: number, outcome: ReportOutcome): StoredContentReport =>
  ({ ...report, closed: { at, outcome }, expiresAt: at + reportRetentionMs });

/** How long the copy of reported content outlives its decision. Only content found fit for the site and unchanged since the report keeps none: otherwise the administrator judged something else. */
export const preservedUntil = (closed: NonNullable<ContentReport["closed"]>, changed: boolean) => (closed.outcome === "kept" && !changed ? undefined : closed.at + preservedCopyRetentionMs);

/**
 * The administrator's decision on content a report hid: its reason and rule replace the precaution, and the owner hears
 * it unless the law forbids. It also answers a pending review request, so the owner may contest again.
 */
function confirmHide(ref: Reference, target: ModerationTarget, preventive: ModerationHide, reason: string, choice: HideChoice) {
  const { preventive: _decided, review: _answered, ...hide } = preventive;
  const moderation: ModerationHide = { ...hide, rule: choice.rule, reason, ...(choice.withholdNotice ? { noticeWithheld: true } : {}) };
  const concealed = isHideConcealed(moderation, target.businessModeration);
  const notice = concealed || !target.ownerId ? undefined : { audience: "owner" as const, event: "confirmed" as const, ownerId: target.ownerId, title: target.title, reason, rule: moderation.rule, ...ref };
  return { moderation, notice, audit: { rule: moderation.rule, ownerNotified: notice !== undefined, ...(concealed ? { noticeWithheld: true as const } : {}) } };
}

/** Pairs the administrator's choice with the hide it settles; one without the other, or a review request the administrator has not read, means that the queue was out of date. */
function settleHide(ref: Reference, target: ModerationTarget | null, reason: string, choice: HideChoice | undefined) {
  const seen = reportedContent(target).preventive;
  if (Boolean(seen) !== Boolean(choice) || seen?.review?.requestedAt !== choice?.reviewedAt) throw new ModerationError("changed");
  return seen && choice ? confirmHide(ref, target!, target!.moderation!, reason, choice) : null;
}

/**
 * Anyone may report a public Negócio or Anúncio. An anonymous report gets no answer; an identified one is the formal
 * notification of Decree 8.771, articles 16-D and 16-E, and gets a receipt and the decision. A report never hides
 * content, except an identified one about intimate images, which hides it until an administrator decides.
 */
export function createContentReports(dependencies: {
  store: ContentReportStore;
  now(): number;
  released(): Promise<boolean>;
  /** Spends one submission of the account, or of the visitor's network without one; false when none is left. */
  admit(accountId?: string): Promise<boolean>;
  /** Hides until an administrator decides, or finds it already hidden. `decided` when an administrator already answered that the content stays; `null` when hiding failed. */
  hide(ref: Reference, preventive: PreventiveHide): Promise<ModerationResult | "decided" | null>;
  accounts(ids: string[]): Promise<Map<string, { email: string }>>;
  notify(notices: ContentReportNotice[]): Promise<void>;
  notifyOwner(notices: ModerationNotice[]): Promise<void>;
}) {
  const { store, now } = dependencies;

  /** When this account first asked for the hide: Infinity if it never did, null if an administrator has since kept or restored the content, which must not leave again at its request, even before the reports are closed. */
  async function firstHideRequest(ref: Reference, own: StoredContentReport[]): Promise<number | null> {
    const earlier = own.filter(report => report.category === "intimate");
    if (earlier.length === 0) return Infinity;
    if (earlier.some(({ closed }) => closed && closed.outcome !== "removed")) return null;
    const since = Math.min(...earlier.map(({ createdAt }) => createdAt));
    return await store.restoredSince(ref, since) ? null : since;
  }

  /** What this account's earlier reports of the content allow the next one to do. */
  async function rights(ref: Reference, category: ReportCategory, accountId: string | undefined) {
    const own = accountId ? (await store.ofTarget(ref)).filter(report => report.reporter?.accountId === accountId) : [];
    // The first report may have hidden the content without its answer arriving, and the person then corrects what they wrote.
    const reportable: ReportedContentState[] = own.some(report => !report.closed) ? ["visible", "hidden"] : ["visible"];
    return { requestedAt: accountId !== undefined && category === "intimate" ? await firstHideRequest(ref, own) : null, reportable };
  }

  async function admit(accountId: string | undefined) {
    if (!await dependencies.released()) throw new ModerationError("unavailable");
    if (!await dependencies.admit(accountId)) throw new ModerationError("limit");
  }

  async function submit(value: z.output<typeof anonymousReportSchema>, reporter?: { accountId: string; name: string }): Promise<{ hidden: ModerationResult | null }> {
    const { category, text, kind, id, submissionId } = value;
    const ref = { kind, id };
    const accountId = reporter?.accountId;
    await admit(accountId);
    const { requestedAt, reportable } = await rights(ref, category, accountId);
    let created: ContentReport | undefined;
    const repeated = await store.submit(ref, submissionId, (target) => {
      if (!target || target.personal || !reportable.includes(reportedContentState(target))) throw new ModerationError("not-found");
      return created = { targetKind: kind, targetId: id, title: target.title, category, text, createdAt: now(), ...(reporter ? { reporter } : {}) };
    });
    if (repeated && !isSameReport(repeated, value, accountId)) throw new ModerationError("changed");
    const { title, createdAt } = repeated ?? created!;
    const hides = accountId !== undefined && requestedAt !== null;
    // An administrator may restore the content between the report's commit and the hide's.
    const hide = hides ? await dependencies.hide(ref, { accountId, unlessRestoredSince: Math.min(requestedAt, createdAt) }) : null;
    const hidden = hide === "decided" ? null : hide;
    // A repeat means that the first answer never arrived, and its notices may have been lost with it: a second e-mail costs less than none.
    await dependencies.notify(receivedNotices({ ...ref, title }, category, accountId, { hidden: hidden !== null, ...(hides && !hide ? { hideFailed: true } : {}) }));
    return { hidden };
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
    /** Ends the named reports with what the content is now: the administrator hides it first, or keeps it. A failure midway leaves the later reports open. */
    async close(actor: { uid: string; admin: boolean }, input: unknown): Promise<{ closed: number }> {
      if (!actor.admin) throw new ModerationError("forbidden");
      const { reports: ids, reason, state: shown, hide, kind, id } = closeReportsSchema.parse(input);
      const ref = { kind, id };
      const at = now();
      const told = new Map<string, ContentReportNotice>();
      const ownerNotices: ModerationNotice[] = [];

      async function closeSome(some: string[], first: boolean) {
        let committed: { accounts: string[]; title: string; ownerNotice: ModerationNotice | undefined } | undefined;
        const outcome: ReportOutcome = ({ visible: "kept", hidden: "hidden", trashed: "removed", removed: "removed" } as const)[shown];
        const auditId = await store.close(ref, some, (target, reports) => {
          const open = reports.filter(report => !report.closed);
          if (reportedContentState(target) !== shown || open.length !== some.length) throw new ModerationError("changed");
          const title = target?.title ?? reports[0]!.title;
          const confirmed = first ? settleHide(ref, target, reason, hide) : null;
          committed = { title, accounts: reports.flatMap(report => (report.reporter ? [report.reporter.accountId] : [])), ownerNotice: confirmed?.notice };
          return {
            reports: reports.map(report => closed(report, at, outcome)),
            ...(confirmed ? { moderation: confirmed.moderation } : {}),
            ...(first ? { audit: { operation: "close_reports", actorId: actor.uid, targetKind: kind, targetId: id, title, reason, ownerNotified: false, at, ...confirmed?.audit } } : {}),
          };
        });
        const { accounts, title, ownerNotice } = committed!;
        for (const accountId of accounts) told.set(accountId, { ...ref, title, event: "decided", accountId, outcome, reason });
        if (ownerNotice) ownerNotices.push({ ...ownerNotice, ...(auditId ? { auditId } : {}) });
      }
      try {
        for (const [index, batch] of (await store.closeBatches(ref, ids)).entries()) await closeSome(batch, index === 0);
      }
      finally {
        await Promise.all([dependencies.notify([...told.values()]), dependencies.notifyOwner(ownerNotices)]);
      }
      return { closed: ids.length };
    },
  };
}
