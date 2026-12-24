import { afterResponse, type MailDelivery, type WaitUntil } from "./afterResponse";
import { noticeCause } from "./noticeCause";
import { createContentReports, type ContentReportNotice } from "@tudomacae/advertiser-identity/contentReport";
import { ModerationError, type createModeration } from "@tudomacae/advertiser-identity/moderation";
import type { ClassifiedsWriteOperation } from "@tudomacae/classifieds-client/protocol";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import type { BusinessClaimMail } from "./businessClaimMail";
import type { ClassifiedsActor } from "./classifiedsCapabilities";
import type { ModerationAccounts } from "./classifiedsModeration";
import { contentReportMails } from "./contentReportMail";
import { createClassifiedsContentReportStore } from "./db/classifiedsContentReports";
import { isSyntheticJourneyEmail } from "./humanChallenge";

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
type Dependencies = ContentReportGates & {
  waitUntil?: WaitUntil | undefined;
  persistence: ClassifiedsPersistence; now(): number; correlationId: string; environment?: string | undefined; release?: string | undefined;
  sendMail?: ((mail: BusinessClaimMail, delivery?: MailDelivery) => Promise<void>) | undefined; publicOrigin?: string | undefined;
  administratorEmails?: (() => Promise<string[]>) | undefined; moderationAccounts?: ModerationAccounts | undefined;
  hide: ReturnType<typeof createModeration>["hide"];
};

export function createClassifiedsContentReports(dependencies: Dependencies) {
  const { persistence, now } = dependencies;
  const accounts = async (ids: string[]) => await dependencies.moderationAccounts?.find(ids) ?? new Map<string, { email: string }>();
  function warn(event: string, details: Record<string, unknown>) {
    console.warn(JSON.stringify({ severity: "WARNING", event, service: "api-worker", environment: dependencies.environment ?? "unknown", release: dependencies.release ?? "unknown", correlationId: dependencies.correlationId, outcome: "failed", ...details }));
  }
  async function recipients(notice: ContentReportNotice) {
    if (notice.event === "urgent") return await dependencies.administratorEmails?.() ?? [];
    const email = (await accounts([notice.accountId])).get(notice.accountId)?.email;
    if (!email) throw Object.assign(new Error("Reporter has no reachable address"), { name: "ReporterUnreachable" });
    return [email];
  }
  /** Resolves with what went wrong, one error per undelivered message. */
  async function deliver(notice: ContentReportNotice, sendMail: (mail: BusinessClaimMail, delivery?: MailDelivery) => Promise<void>, publicOrigin: string): Promise<unknown[]> {
    try {
      const mails = contentReportMails(notice, publicOrigin, (await recipients(notice)).filter(email => !isSyntheticJourneyEmail(email)));
      return (await Promise.allSettled(mails.map(mail => sendMail(mail, { afterResponse: dependencies.waitUntil !== undefined })))).flatMap(result => result.status === "rejected" ? [result.reason as unknown] : []);
    }
    catch (error) {
      return [error];
    }
  }
  /** The report already committed and stays in the queue and the daily digest; a failed notice is reported. */
  async function deliverAll(notices: ContentReportNotice[]) {
    const { sendMail, publicOrigin } = dependencies;
    if (!sendMail || !publicOrigin) return;
    const errors = (await Promise.all(notices.map(notice => deliver(notice, sendMail, publicOrigin)))).flat();
    if (errors.length > 0) warn("content_report_notice_failed", { count: errors.length, causeCode: noticeCause(errors) });
  }
  const notify = (notices: ContentReportNotice[]) => afterResponse(dependencies.waitUntil, deliverAll(notices));
  const reports = createContentReports({
    store: createClassifiedsContentReportStore(persistence), now, accounts, notify,
    released: async () => await dependencies.reportsReleased?.() === true,
    // Without a limiter nothing holds back abuse, so the form stays closed.
    admit: async accountId => await dependencies.admitReport?.(accountId) === true,
    async hide(ref) {
      try {
        const result = await dependencies.hide({ uid: reportActorId, admin: true }, { ...ref, rule: "adult", reason: preventiveReason });
        return result.changed ? result : null;
      }
      catch (error) {
        // The administrators still hear at once, and the notice says the content is up.
        warn("content_report_hide_failed", { causeCode: error instanceof ModerationError ? error.code : "unknown" });
        return null;
      }
    },
  });
  return {
    listOpen: reports.listOpen,
    submitAnonymous: reports.submitAnonymous,
    async write(operation: ClassifiedsWriteOperation, input: unknown, actor: ClassifiedsActor) {
      if (operation === "reports.submitIdentified") return reports.submitIdentified(actor, input);
      if (operation === "reports.close") return reports.close(actor, input);
    },
  };
}
