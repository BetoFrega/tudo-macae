import { saoPauloDayAndHour } from "@tudomacae/civil-time";
import { contestOf } from "./businessClaimLedger";
import type { BusinessClaimStore } from "./businessClaims";

/** A request waits this long before administrators are reminded of it. */
export const businessClaimReminderDelayMs = 24 * 60 * 60 * 1000;
/** Reminders wait for this hour in Macaé, so a request that turns a day old at night is announced in the morning. */
const firstReminderHour = 8;

export interface OverdueBusinessClaim {
  businessId: string;
  businessTitle: string;
  claimId: string;
  submittedAt: number;
  contest: boolean;
}

export interface BusinessClaimReminderStore {
  listPending: BusinessClaimStore["listPending"];
  /** Records that `day` (`YYYY-MM-DD` in Macaé) has its reminder; false when another run already took it. */
  reserveDay(day: string): Promise<boolean>;
  /** Gives `day` back so a later run tries again. */
  releaseDay(day: string): Promise<void>;
}

/** Sends at most one reminder a day, listing every request undecided for 24 hours, until someone decides them. */
export function createBusinessClaimReminders(dependencies: {
  store: BusinessClaimReminderStore;
  /** Rejects only when no administrator received the message; the day is then open again for the next run. */
  send(claims: OverdueBusinessClaim[]): Promise<void>;
  /** Requests nobody should be reminded of, such as an automated journey's. */
  ignores?: (claim: { claimantEmail: string }) => boolean;
}) {
  const { store } = dependencies;
  return {
    async sendDue(now: number): Promise<{ reminded: number }> {
      const { day, hour } = saoPauloDayAndHour(now);
      if (hour < firstReminderHour) return { reminded: 0 };
      const overdue = (await store.listPending()).flatMap(({ businessId, ledger, business }) => business
        ? ledger.claims
            .filter(claim => claim.status === "pending" && now - claim.submittedAt >= businessClaimReminderDelayMs && !dependencies.ignores?.(claim))
            .map((claim): OverdueBusinessClaim => ({
              businessId, businessTitle: business.title, claimId: claim.id, submittedAt: claim.submittedAt, contest: Boolean(contestOf(ledger, business)),
            }))
        : [])
        .sort((left, right) => left.submittedAt - right.submittedAt);
      // The day is stored before the message leaves, so overlapping runs never send it twice.
      if (overdue.length === 0 || !await store.reserveDay(day)) return { reminded: 0 };
      try {
        await dependencies.send(overdue);
      }
      catch (error) {
        await store.releaseDay(day);
        throw error;
      }
      return { reminded: overdue.length };
    },
  };
}
