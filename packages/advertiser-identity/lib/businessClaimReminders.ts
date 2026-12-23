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

/** The Macaé day each request was last announced on, by claim id. */
export type BusinessClaimReminderDays = Record<string, string>;

export interface BusinessClaimReminderStore {
  listPending: BusinessClaimStore["listPending"];
  /** Applies `change` atomically; it may run again when another run commits first. */
  update(change: (days: BusinessClaimReminderDays) => BusinessClaimReminderDays): Promise<void>;
}

/** Reminds administrators of each request once per day until someone decides it, in one message per run. */
export function createBusinessClaimReminders(dependencies: {
  store: BusinessClaimReminderStore;
  /** Rejects only when no administrator received the message; the requests are then due again on the next run. */
  send(claims: OverdueBusinessClaim[]): Promise<void>;
  /** Requests nobody should be reminded of, such as an automated journey's. */
  ignores?: (claim: { claimantEmail: string }) => boolean;
}) {
  const { store } = dependencies;
  return {
    async sendDue(now: number): Promise<{ reminded: number }> {
      const { day, hour } = saoPauloDayAndHour(now);
      if (hour < firstReminderHour) return { reminded: 0 };
      const overdue = (await store.listPending()).flatMap(({ businessId, ledger, business }) => ledger.claims
        .filter(claim => claim.status === "pending" && now - claim.submittedAt >= businessClaimReminderDelayMs && !dependencies.ignores?.(claim))
        .map((claim): OverdueBusinessClaim => ({
          businessId, businessTitle: business?.title ?? "", claimId: claim.id, submittedAt: claim.submittedAt, contest: Boolean(contestOf(ledger, business)),
        })))
        .sort((left, right) => left.submittedAt - right.submittedAt);
      if (overdue.length === 0) return { reminded: 0 };
      let due: OverdueBusinessClaim[] = [];
      // The day is stored before the message leaves, so overlapping runs never announce a request twice.
      await store.update((days) => {
        due = overdue.filter(claim => days[claim.claimId] !== day);
        return due.length > 0 ? Object.fromEntries(overdue.map(claim => [claim.claimId, day])) : days;
      });
      if (due.length === 0) return { reminded: 0 };
      try {
        await dependencies.send(due);
      }
      catch (error) {
        const unsent = new Set(due.map(claim => claim.claimId));
        await store.update(days => Object.fromEntries(Object.entries(days).filter(([claimId]) => !unsent.has(claimId))));
        throw error;
      }
      return { reminded: due.length };
    },
  };
}
