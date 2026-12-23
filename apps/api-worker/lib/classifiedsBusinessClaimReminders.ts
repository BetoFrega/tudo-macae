import { createBusinessClaimReminders } from "@tudomacae/advertiser-identity/businessClaim";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import { businessClaimReminderMails, type BusinessClaimMail } from "./businessClaimMail";
import { createClassifiedsBusinessClaimReminderStore } from "./db/classifiedsBusinessClaimReminders";
import { isSyntheticJourneyEmail } from "./humanChallenge";

/** Composes the daily reminder of undecided requests over D1 and the Worker's e-mail. */
export function createClassifiedsBusinessClaimReminders(dependencies: {
  persistence: ClassifiedsPersistence;
  administratorEmails: () => Promise<string[]>;
  sendMail: (mail: BusinessClaimMail) => Promise<void>;
  publicOrigin: string;
  /** Reports deliveries that failed while another administrator received the message. */
  reportFailed: (count: number) => void;
  now: number;
}) {
  return createBusinessClaimReminders({
    store: createClassifiedsBusinessClaimReminderStore(dependencies.persistence),
    ignores: claim => isSyntheticJourneyEmail(claim.claimantEmail),
    async send(claims) {
      const mails = businessClaimReminderMails(claims, dependencies.publicOrigin, await dependencies.administratorEmails(), dependencies.now);
      const failed = (await Promise.allSettled(mails.map(dependencies.sendMail))).filter(result => result.status === "rejected").length;
      if (failed === mails.length) throw new Error("No administrator received the reminder");
      if (failed > 0) dependencies.reportFailed(failed);
    },
  });
}
