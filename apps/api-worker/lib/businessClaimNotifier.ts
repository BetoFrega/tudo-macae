import type { BusinessClaimNotice } from "@tudomacae/advertiser-identity/businessClaim";
import { businessClaimMails, type BusinessClaimMail } from "./businessClaimMail";
import type { ClassifiedsActor } from "./classifiedsCapabilities";
import { isSyntheticJourneyEmail } from "./humanChallenge";

/** A production journey's claim would page the administrators every day; owners are still told. */
function withoutJourneyPages<T extends object>(actor: ClassifiedsActor | undefined, notices: T[]) {
  return isSyntheticJourneyEmail(actor?.email) ? notices.filter(notice => !("audience" in notice)) : notices;
}

export function createBusinessClaimNotifier(dependencies: {
  actor?: ClassifiedsActor; correlationId: string; environment?: string | undefined; release?: string | undefined;
  sendMail?: (mail: BusinessClaimMail) => Promise<void>; publicOrigin?: string; administratorEmails?: () => Promise<string[]>;
}) {
  return async (all: BusinessClaimNotice[]) => {
    const { sendMail, publicOrigin } = dependencies;
    if (!sendMail || !publicOrigin) return;
    const notices = withoutJourneyPages(dependencies.actor, all);
    let administrators: string[] = [];
    let unresolved = 0;
    if (notices.some(notice => "audience" in notice)) {
      try {
        administrators = await dependencies.administratorEmails?.() ?? [];
      }
      catch {
        unresolved = 1;
      }
    }
    const sent = await Promise.allSettled(notices.flatMap(notice => businessClaimMails(notice, publicOrigin, administrators)).map(sendMail));
    const failed = sent.filter(result => result.status === "rejected").length + unresolved;
    // The review already committed; a failed notice is reported, never retried by repeating the review.
    if (failed > 0) console.warn(JSON.stringify({ severity: "WARNING", event: "business_claim_notice_failed", service: "api-worker", environment: dependencies.environment ?? "unknown", release: dependencies.release ?? "unknown", correlationId: dependencies.correlationId, outcome: "failed", count: failed }));
  };
}
