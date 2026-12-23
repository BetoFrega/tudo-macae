import { randomUUID } from "node:crypto";
import type { BusinessClaimNotice } from "@tudomacae/advertiser-identity/businessClaim";
import type { ClaimNoticeFailure } from "@tudomacae/advertiser-identity/administratorDigest";
import { businessClaimMails, type BusinessClaimMail } from "./businessClaimMail";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import { recordNoticeFailures } from "./db/classifiedsAdministratorDigest";
import { isSyntheticJourneyEmail } from "./humanChallenge";

const isForAdministrators = (notice: BusinessClaimNotice) => "audience" in notice;

function noticeAudience(notice: BusinessClaimNotice): ClaimNoticeFailure["audience"] {
  if ("audience" in notice) return notice.audience;
  return "ownerEmail" in notice ? "owner" : "claimant";
}

/** E-mails claim notices after the claim committed: a failure is reported and stored for the daily digest, never retried by repeating the claim. */
export function createBusinessClaimNotifier({ persistence, actorEmail, now, sendMail, publicOrigin, administratorEmails, warn }: {
  persistence: ClassifiedsPersistence;
  actorEmail: string | undefined;
  now: () => number;
  sendMail: ((mail: BusinessClaimMail) => Promise<void>) | undefined;
  publicOrigin: string | undefined;
  administratorEmails: (() => Promise<string[]>) | undefined;
  warn: (event: string, details: Record<string, unknown>) => void;
}) {
  const synthetic = isSyntheticJourneyEmail(actorEmail);

  /** `undefined` when the addresses could not be read. */
  async function administratorsFor(notices: BusinessClaimNotice[]) {
    if (!notices.some(isForAdministrators)) return [];
    try {
      return await administratorEmails?.() ?? [];
    }
    catch {
      return undefined;
    }
  }

  async function record(notices: Set<BusinessClaimNotice>) {
    const at = now();
    const failures: ClaimNoticeFailure[] = [...notices].map(notice => ({ businessId: notice.businessId, businessTitle: notice.businessTitle, audience: noticeAudience(notice), at }));
    try {
      await recordNoticeFailures(persistence, failures, randomUUID);
    }
    catch (error) {
      warn("business_claim_notice_failure_unrecorded", { causeCode: error instanceof Error ? error.name : "unknown" });
    }
  }

  return async (all: BusinessClaimNotice[]) => {
    if (!sendMail || !publicOrigin) return;
    // A production journey's claim would page the administrators every day; owners are still told.
    const notices = synthetic ? all.filter(notice => !isForAdministrators(notice)) : all;
    const administrators = await administratorsFor(notices);
    const deliveries = notices.flatMap(notice => businessClaimMails(notice, publicOrigin, administrators ?? []).map(mail => ({ notice, mail })));
    const sent = await Promise.allSettled(deliveries.map(({ mail }) => sendMail(mail)));
    const undelivered = deliveries.filter((_, index) => sent[index]!.status === "rejected").map(({ notice }) => notice);
    const count = undelivered.length + (administrators ? 0 : 1);
    if (count === 0) return;
    warn("business_claim_notice_failed", { count });
    if (!synthetic) await record(new Set([...undelivered, ...administrators ? [] : notices.filter(isForAdministrators)]));
  };
}
