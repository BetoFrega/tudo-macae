import { formatElapsed, formatSaoPauloDateTimeInput } from "@tudomacae/civil-time";
import type { BusinessClaimStore } from "./businessClaims";

/** A request older than this without a decision is reminded. */
const reminderAfterMs = 24 * 60 * 60 * 1000;
/** First hour of the day, in Macaé, a reminder may go out. */
const reminderHour = 8;

export interface WaitingBusinessClaim {
  businessId: string;
  title: string;
  /** How long the oldest pending request has waited, ready to read (`há 2 dias`). */
  waited: string;
}

export interface BusinessClaimReminderStore {
  listPending: BusinessClaimStore["listPending"];
  /** Records that `day` (`YYYY-MM-DD` in Macaé) has its reminder; false when another run already took it. */
  reserveDay(day: string): Promise<boolean>;
  /** Gives `day` back after no administrator received its reminder, so a later run tries again. */
  releaseDay(day: string): Promise<void>;
}

/** One e-mail a day tells each administrator which requests have waited 24 hours or more, until someone decides them. */
export function createBusinessClaimReminders(dependencies: {
  store: BusinessClaimReminderStore;
  administratorEmails(): Promise<string[]>;
  send(to: string, waiting: WaitingBusinessClaim[]): Promise<void>;
  /** Requests from automated test accounts never reach an administrator. */
  isTestAccount(email: string): boolean;
}) {
  async function waitingAt(now: number): Promise<WaitingBusinessClaim[]> {
    return (await dependencies.store.listPending()).flatMap(({ businessId, ledger, business }) => {
      const submitted = ledger.claims
        .filter(claim => claim.status === "pending" && !dependencies.isTestAccount(claim.claimantEmail))
        .map(claim => claim.submittedAt);
      const oldest = Math.min(...submitted);
      return business && oldest <= now - reminderAfterMs ? [{ businessId, title: business.title, waited: formatElapsed(oldest, now) }] : [];
    });
  }
  return {
    async sendDue(now: number): Promise<{ requests: number; sent: number; failed: number }> {
      const nothing = { requests: 0, sent: 0, failed: 0 };
      const [day, time] = formatSaoPauloDateTimeInput(now).split("T") as [string, string];
      if (Number(time.slice(0, 2)) < reminderHour) return nothing;
      const waiting = await waitingAt(now);
      if (waiting.length === 0) return nothing;
      const administrators = await dependencies.administratorEmails();
      if (administrators.length === 0 || !await dependencies.store.reserveDay(day)) return nothing;
      const results = await Promise.allSettled(administrators.map(to => dependencies.send(to, waiting)));
      const failed = results.filter(result => result.status === "rejected").length;
      if (failed === administrators.length) await dependencies.store.releaseDay(day);
      return { requests: waiting.length, sent: administrators.length - failed, failed };
    },
  };
}
