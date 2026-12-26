import { afterResponse, type MailDelivery, type WaitUntil } from "./afterResponse";
import type { BusinessClaimMail } from "./businessClaimMail";
import { isSyntheticJourneyEmail } from "./humanChallenge";
import { noticeCause } from "./noticeCause";

export interface OperationSource { correlationId: string; environment?: string | undefined; release?: string | undefined }
export interface NoticeDeliveryDependencies extends OperationSource {
  /** Keeps the invocation alive for work that ends after the response; absent, the response waits. */
  waitUntil?: WaitUntil | undefined;
  sendMail?: ((mail: BusinessClaimMail, delivery?: MailDelivery) => Promise<void>) | undefined;
  publicOrigin?: string | undefined;
}

export const operationWarning = ({ correlationId, environment = "unknown", release = "unknown" }: OperationSource) => (event: string, details: Record<string, unknown>) =>
  console.warn(JSON.stringify({ severity: "WARNING", event, service: "api-worker", environment, release, correlationId, outcome: "failed", ...details }));

/** The decision already committed; a failed notice is reported and recorded, never retried by repeating the decision. */
export function createNoticeDelivery<Notice>(dependencies: NoticeDeliveryDependencies, rules: {
  /** Names the warnings: `<event>_failed` and `<event>_failure_unrecorded`. */
  event: string;
  /** Resolves the addresses of every notice together, so a decision told to many people reads them once. The result rejects for a notice that reaches nobody, and one failed lookup must not stop the notices that do not need it. */
  recipients(notices: readonly Notice[]): (notice: Notice) => Promise<string[]>;
  mails(notice: Notice, publicOrigin: string, recipients: readonly string[]): BusinessClaimMail[];
  /** Keeps the notices that missed a recipient where an administrator finds them. */
  record(failed: Notice[]): Promise<void>;
}) {
  const warn = operationWarning(dependencies);
  /** Resolves with what went wrong, one error per undelivered message. */
  async function deliver(notice: Notice, recipients: ReturnType<typeof rules.recipients>, sendMail: NonNullable<NoticeDeliveryDependencies["sendMail"]>, publicOrigin: string): Promise<unknown[]> {
    try {
      const mails = rules.mails(notice, publicOrigin, (await recipients(notice)).filter(email => !isSyntheticJourneyEmail(email)));
      return (await Promise.allSettled(mails.map(mail => sendMail(mail, { afterResponse: dependencies.waitUntil !== undefined })))).flatMap(result => result.status === "rejected" ? [result.reason as unknown] : []);
    }
    catch (error) {
      return [error];
    }
  }
  async function deliverAll(notices: Notice[]) {
    const { sendMail, publicOrigin } = dependencies;
    if (!sendMail || !publicOrigin) return;
    const recipients = rules.recipients(notices);
    const failures = await Promise.all(notices.map(notice => deliver(notice, recipients, sendMail, publicOrigin)));
    const errors = failures.flat();
    if (errors.length === 0) return;
    warn(`${rules.event}_failed`, { count: errors.length, causeCode: noticeCause(errors) });
    try {
      await rules.record(notices.filter((_, index) => failures[index]!.length > 0));
    }
    catch (error) {
      warn(`${rules.event}_failure_unrecorded`, { causeCode: error instanceof Error ? error.name : "unknown" });
    }
  }
  return (notices: Notice[]) => afterResponse(dependencies.waitUntil, deliverAll(notices));
}
