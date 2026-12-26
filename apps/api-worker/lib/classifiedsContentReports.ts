import { createContentReports, type ContentReportNotice } from "@tudomacae/advertiser-identity/contentReport";
import { ModerationError, type createModeration, type ModerationNotice } from "@tudomacae/advertiser-identity/moderation";
import type { ClassifiedsReadOperation, ClassifiedsWriteOperation } from "@tudomacae/classifieds-client/protocol";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import type { ClassifiedsActor } from "./classifiedsCapabilities";
import type { ModerationAccounts } from "./classifiedsModeration";
import { contentReportMails } from "./contentReportMail";
import { recordNoticeFailures } from "./db/classifiedsAdministratorDigest";
import { createClassifiedsContentReportStore } from "./db/classifiedsContentReports";
import type { OfferingRelease } from "./db/classifiedsPreservedContent";
import { createNoticeDelivery, operationWarning, type NoticeDeliveryDependencies } from "./noticeDelivery";

/** Named in the history when an identified report of an intimate image hides content; no account carries it. */
const reportActorId = "content-report";
/** The owner reads this, so it says neither who reported nor what. */
const preventiveReason = "Ocultamos por precaução enquanto a nossa equipe analisa um aviso sobre este conteúdo.";

export interface ContentReportGates {
  /** The `content-reports` release decision; absent keeps new reports closed. */
  reportsReleased?: () => Promise<boolean>;
  /** Spends one report of the account, or of the request's network without one; absent keeps new reports closed. */
  admitReport?: (accountId?: string) => Promise<boolean>;
}
type Dependencies = ContentReportGates & NoticeDeliveryDependencies & {
  persistence: ClassifiedsPersistence; now(): number; offeringFlag?: OfferingRelease | undefined;
  administratorEmails?: (() => Promise<string[]>) | undefined; moderationAccounts?: ModerationAccounts | undefined;
  /** Shared with `hide`, so a report is only admitted by the decision that also lets it hide. */
  moderationReleased?: (() => Promise<boolean>) | undefined;
  hide: ReturnType<typeof createModeration>["hide"];
  notifyOwner: (notices: ModerationNotice[]) => Promise<void>;
};

export function createClassifiedsContentReports(dependencies: Dependencies) {
  const { persistence, now } = dependencies;
  const accounts = async (ids: string[]) => await dependencies.moderationAccounts?.find(ids) ?? new Map<string, { email: string }>();
  const warn = operationWarning(dependencies);
  const notify = createNoticeDelivery<ContentReportNotice>(dependencies, {
    event: "content_report_notice",
    mails: contentReportMails,
    recipients(notices) {
      const reporters = [...new Set(notices.flatMap(notice => notice.event === "urgent" ? [] : [notice.accountId]))];
      const administrators = notices.some(({ event }) => event === "urgent") ? dependencies.administratorEmails?.() : undefined;
      const found = reporters.length > 0 ? accounts(reporters) : undefined;
      return async (notice) => {
        if (notice.event === "urgent") return await administrators ?? [];
        const email = (await found)?.get(notice.accountId)?.email;
        if (!email) throw Object.assign(new Error("Reporter has no reachable address"), { name: "ReporterUnreachable" });
        return [email];
      };
    },
    /** The digest says that a notice is missing, never whose. */
    record: notices => recordNoticeFailures(persistence, notices.map(({ kind, title, event }) => ({ reported: { kind, title }, audience: event === "urgent" ? "administrators" : "reporter", at: now() })), () => crypto.randomUUID()),
  });
  const reports = createContentReports({
    store: createClassifiedsContentReportStore(persistence, async id => await dependencies.offeringFlag?.(id) ?? "unavailable"), now, accounts, notify, notifyOwner: dependencies.notifyOwner,
    // An identified intimate report promises that the content leaves the site, so reports stay closed while hiding is.
    async released() {
      const [reports, moderation] = await Promise.all([dependencies.reportsReleased?.(), dependencies.moderationReleased?.()]);
      return reports === true && moderation === true;
    },
    // Without a limiter nothing holds back abuse, so the form stays closed.
    admit: async accountId => await dependencies.admitReport?.(accountId) === true,
    async hide(ref, preventive) {
      try {
        const result = await dependencies.hide({ uid: reportActorId, admin: true }, { ...ref, rule: "adult", reason: preventiveReason }, preventive);
        return result.hidden ? result : null;
      }
      catch (error) {
        if (error instanceof ModerationError && error.code === "changed") return "decided";
        // The administrators still hear at once, and the notice says the content is up.
        warn("content_report_hide_failed", { targetKind: ref.kind, targetId: ref.id, causeCode: error instanceof ModerationError ? error.code : error instanceof Error ? error.name : "unknown" });
        return null;
      }
    },
  });
  /** A stored report must reach its hide and its notices, and a stored decision its own, even when the web client stops waiting for the answer. */
  function outliveRequest<Result>(work: Promise<Result>) {
    dependencies.waitUntil?.(work.catch(() => undefined));
    return work;
  }
  return {
    /** Reads for an administrator; `authorize` throws for anyone else. */
    reads: (authorize: () => unknown): Partial<Record<ClassifiedsReadOperation, () => unknown>> => ({
      "reports.open": () => {
        authorize();
        return reports.listOpen();
      },
      "reports.count": () => {
        authorize();
        return reports.countOpen();
      },
    }),
    submitAnonymous: (input: unknown) => outliveRequest(reports.submitAnonymous(input)),
    async write(operation: ClassifiedsWriteOperation, input: unknown, actor: ClassifiedsActor) {
      if (operation === "reports.submitIdentified") return outliveRequest(reports.submitIdentified(actor, input));
      if (operation === "reports.close") return outliveRequest(reports.close(actor, input));
    },
  };
}
