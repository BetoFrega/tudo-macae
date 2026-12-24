import { z } from "zod";
import { ModerationError, moderationTargetSchema, type ModerationAudit, type ModerationResult, type ModerationTarget, type ModerationTargetKind } from "./moderation";

export type ReportCategory = "fraud" | "prohibited" | "incorrect" | "spam" | "other" | "intimate" | "violence_against_women" | "child_safety";
interface ReportCategoryRule {
  label: string;
  /** Administrators hear at once instead of in the daily digest. */
  urgent: boolean;
  /** The legal deadline to decide, counted from the report. */
  decideWithinMs?: number;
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
  child_safety: { label: "Exploração ou abuso de criança ou adolescente", urgent: true },
};
export const reportTextLimit = 1000;
/** Refused submissions tell the person to wait; the network limit is all that holds back anonymous abuse. */
export const reportLimits = { account: { window: 24 * 60 * 60, max: 10 }, network: { window: 60 * 60, max: 5 } };
/** Privacy Policy, section 6. */
const reportRetentionMs = 180 * day;
/** Law 15.211/2025, article 27: six months, whichever months they are. */
const childSafetyRetentionMs = 184 * day;

export const anonymousReportSchema = moderationTargetSchema.extend({
  category: z.enum(Object.keys(reportCategories) as [ReportCategory, ...ReportCategory[]], "Escolha o que aconteceu."),
  text: z.string().trim().min(1, "Conte o que aconteceu.").max(reportTextLimit, `Use até ${reportTextLimit} caracteres.`),
});
export const identifiedReportSchema = anonymousReportSchema.extend({ name: z.string().trim().min(1, "Informe seu nome.").max(120, "Use até 120 caracteres no nome.") });
export const closeReportsSchema = moderationTargetSchema.extend({
  reports: z.array(z.string().min(1).max(128)).min(1).max(100),
  reason: z.string().trim().min(1, "Informe o motivo.").max(500, "Use até 500 caracteres no motivo."),
});
export type AnonymousReportInput = z.input<typeof anonymousReportSchema>;
export type IdentifiedReportInput = z.input<typeof identifiedReportSchema>;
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

export type ReportedContentState = "visible" | "hidden" | "removed";
/** What the public finds: a Negócio takes its ads along when it is hidden or in the trash. */
export function reportedContentState(target: ModerationTarget | null): ReportedContentState {
  if (target?.moderation || target?.businessModeration) return "hidden";
  return !target || target.trashed ? "removed" : "visible";
}

export interface ContentReportStore {
  /** Reads the content and stores the report in one commit. */
  submit(ref: Reference, create: (target: ModerationTarget | null) => ContentReport): Promise<void>;
  /** Every report of one content still kept, open or closed. */
  ofTarget(ref: Reference): Promise<StoredContentReport[]>;
  open(): Promise<{ report: StoredContentReport; state: ReportedContentState }[]>;
  /** Replaces the named reports and records the audit in one commit. */
  close(ref: Reference, ids: string[], decide: (target: ModerationTarget | null, reports: StoredContentReport[]) => { reports: StoredContentReport[]; audit: ModerationAudit }): Promise<void>;
}
export type ContentReportNotice = Reference & { title: string } & (
  | { event: "urgent"; category: ReportCategory; hidden: boolean }
  | { event: "received"; accountId: string }
  | { event: "decided"; accountId: string; outcome: ReportOutcome; reason: string }
);
export interface OpenReportGroup extends Reference {
  title: string;
  state: ReportedContentState;
  reports: { id: string; category: ReportCategory; text: string; createdAt: number; decideBy?: number; reporter?: { name: string; email?: string } }[];
}

const decideBy = ({ category, createdAt }: Pick<ContentReport, "category" | "createdAt">) => {
  const limit = reportCategories[category].decideWithinMs;
  return limit === undefined ? undefined : createdAt + limit;
};

/** Content with a deadline first, then the oldest report. */
function groupOpen(entries: Awaited<ReturnType<ContentReportStore["open"]>>, emails: Map<string, { email: string }>): OpenReportGroup[] {
  const groups = new Map<string, OpenReportGroup>();
  for (const { report, state } of entries.toSorted((left, right) => left.report.createdAt - right.report.createdAt)) {
    const key = `${report.targetKind}:${report.targetId}`;
    const group = groups.get(key) ?? { kind: report.targetKind, id: report.targetId, title: report.title, state, reports: [] };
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
  /** Hides until an administrator decides; `null` when hiding is not available or the content is already hidden. */
  hide(ref: Reference): Promise<ModerationResult | null>;
  accounts(ids: string[]): Promise<Map<string, { email: string }>>;
  notify(notices: ContentReportNotice[]): Promise<void>;
}) {
  const { store, now } = dependencies;

  /** Repeating a notification an administrator already refused must not take the content down again. */
  async function mayHide(ref: Reference, category: ReportCategory, accountId: string | undefined) {
    if (category !== "intimate" || !accountId) return false;
    return !(await store.ofTarget(ref)).some(report => report.category === "intimate" && report.closed?.outcome === "kept" && report.reporter?.accountId === accountId);
  }

  async function submit(value: z.output<typeof anonymousReportSchema>, reporter?: { accountId: string; name: string }): Promise<{ hidden: ModerationResult | null }> {
    if (!await dependencies.released()) throw new ModerationError("unavailable");
    if (!await dependencies.admit(reporter?.accountId)) throw new ModerationError("limit");
    const { category, text, kind, id } = value;
    const ref = { kind, id };
    const hides = await mayHide(ref, category, reporter?.accountId);
    let title = "";
    await store.submit(ref, (target) => {
      if (!target || target.personal || reportedContentState(target) !== "visible") throw new ModerationError("not-found");
      title = target.title;
      return { targetKind: kind, targetId: id, title, category, text, createdAt: now(), ...(reporter ? { reporter } : {}) };
    });
    const hidden = hides ? await dependencies.hide(ref) : null;
    await dependencies.notify([
      ...(reportCategories[category].urgent ? [{ ...ref, title, event: "urgent" as const, category, hidden: hidden !== null }] : []),
      ...(reporter ? [{ ...ref, title, event: "received" as const, accountId: reporter.accountId }] : []),
    ]);
    return { hidden };
  }

  return {
    submitAnonymous: async (input: unknown) => submit(anonymousReportSchema.parse(input)),
    async submitIdentified(actor: { uid: string; emailVerified?: boolean }, input: unknown) {
      if (actor.emailVerified !== true) throw new ModerationError("unverified");
      const { name, ...value } = identifiedReportSchema.parse(input);
      return submit(value, { accountId: actor.uid, name });
    },
    /** The caller has already required an administrator. */
    async listOpen(): Promise<OpenReportGroup[]> {
      const entries = await store.open();
      const ids = new Set(entries.flatMap(({ report }) => (report.reporter ? [report.reporter.accountId] : [])));
      return groupOpen(entries, ids.size ? await dependencies.accounts([...ids]) : new Map());
    },
    /** Ends the named reports with what the content is now: the administrator hides it first, or keeps it. */
    async close(actor: { uid: string; admin: boolean }, input: unknown): Promise<{ closed: number }> {
      if (!actor.admin) throw new ModerationError("forbidden");
      const { reports: ids, reason, kind, id } = closeReportsSchema.parse(input);
      const ref = { kind, id };
      let notices: ContentReportNotice[] = [];
      await store.close(ref, ids, (target, reports) => {
        if (reports.length !== ids.length || reports.some(report => report.closed)) throw new ModerationError("changed");
        const at = now();
        const state = reportedContentState(target);
        const outcome: ReportOutcome = state === "visible" ? "kept" : state;
        const title = target?.title ?? reports[0]!.title;
        const accounts = new Set(reports.flatMap(report => (report.reporter ? [report.reporter.accountId] : [])));
        notices = [...accounts].map(accountId => ({ ...ref, title, event: "decided", accountId, outcome, reason }));
        return {
          reports: reports.map(report => ({ ...report, closed: { at, outcome }, expiresAt: at + (report.category === "child_safety" ? childSafetyRetentionMs : reportRetentionMs) })),
          audit: { operation: "close_reports", actorId: actor.uid, targetKind: kind, targetId: id, title, reason, ownerNotified: false, at },
        };
      });
      await dependencies.notify(notices);
      return { closed: ids.length };
    },
  };
}
