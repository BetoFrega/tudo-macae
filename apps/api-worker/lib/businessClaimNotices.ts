import type { BusinessClaimNotice } from "@tudomacae/advertiser-identity/businessClaim";
import type { FailedNotice } from "@tudomacae/advertiser-identity/administratorDigest";
import { businessClaimMails, type BusinessClaimMail } from "./businessClaimMail";

function recipientOf(notice: BusinessClaimNotice): FailedNotice["recipient"] {
  if ("audience" in notice) return "administrators";
  return "ownerEmail" in notice ? "owner" : "claimant";
}

/** E-mails each notice of a committed review. A failure is reported and kept for the administrators' digest, never retried by repeating the review. */
export function createBusinessClaimNotifier(dependencies: {
  sendMail(mail: BusinessClaimMail): Promise<void>;
  publicOrigin: string;
  administratorEmails(): Promise<string[]>;
  recordFailures(failed: FailedNotice[]): Promise<void>;
  /** Receives how many e-mails did not leave. */
  reportFailures(count: number): void;
  now(): number;
}) {
  async function deliver(notice: BusinessClaimNotice): Promise<number> {
    try {
      const administrators = "audience" in notice ? await dependencies.administratorEmails() : [];
      const sent = await Promise.allSettled(businessClaimMails(notice, dependencies.publicOrigin, administrators).map(dependencies.sendMail));
      return sent.filter(result => result.status === "rejected").length;
    }
    catch {
      return 1;
    }
  }
  return async (notices: BusinessClaimNotice[]) => {
    const outcomes = await Promise.all(notices.map(async notice => ({ notice, failures: await deliver(notice) })));
    const failed = outcomes.filter(({ failures }) => failures > 0);
    if (failed.length === 0) return;
    dependencies.reportFailures(failed.reduce((total, { failures }) => total + failures, 0));
    const at = dependencies.now();
    // The review already committed, so a record that cannot be kept leaves only the report above.
    await dependencies.recordFailures(failed.map(({ notice }) => ({
      businessId: notice.businessId, businessTitle: notice.businessTitle, recipient: recipientOf(notice), at,
    }))).catch(() => undefined);
  };
}
