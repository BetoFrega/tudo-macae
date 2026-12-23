import { expect, test } from "vitest";
import { createBusinessClaimReminders, type BusinessClaim, type ClaimedBusiness, type OverdueBusinessClaim } from "../businessClaim";

const hour = 60 * 60 * 1000;
/** 09:00 in Macaé. */
const morning = Date.UTC(2026, 11, 23, 12);
const bakery: ClaimedBusiness = { title: "Padaria", claimable: true, phones: [] };

function pendingClaim(id: string, age: number): BusinessClaim {
  return { id, claimantId: id, claimantEmail: `${id}@example.test`, status: "pending", responsibleName: "Ana", evidence: { kind: "cnpj", cnpj: "11222333000181" }, submittedAt: morning - age };
}

function fixture(entries: { claims: BusinessClaim[]; business: ClaimedBusiness | null }[]) {
  let reserved: string | undefined;
  const sent: OverdueBusinessClaim[][] = [];
  const reminders = createBusinessClaimReminders({
    store: {
      listPending: async () => entries.map(({ claims, business }, index) => ({ businessId: `business-${index}`, ledger: { revision: 1, claims }, business })),
      reserveDay: async (day) => {
        if (reserved === day) return false;
        reserved = day;
        return true;
      },
      releaseDay: async () => {
        reserved = undefined;
      },
    },
    send: async (claims) => {
      sent.push(claims);
    },
  });
  return { reminders, sentIds: () => sent.map(claims => claims.map(claim => claim.claimId)) };
}

test("a request that turns a day old after the day's reminder waits for the next one", async () => {
  const f = fixture([{ claims: [pendingClaim("late", 22 * hour), pendingClaim("old", 30 * hour)], business: bakery }]);

  expect(await f.reminders.sendDue(morning)).toEqual({ reminded: 1 });
  expect(await f.reminders.sendDue(morning + 3 * hour)).toEqual({ reminded: 0 });
  expect(await f.reminders.sendDue(morning + 24 * hour)).toEqual({ reminded: 2 });
  expect(f.sentIds()).toEqual([["old"], ["old", "late"]]);
});

test("a deleted Business is never announced and leaves the day open", async () => {
  const deleted = { claims: [pendingClaim("orphan", 72 * hour)], business: null };
  const f = fixture([deleted, { claims: [pendingClaim("late", 23 * hour)], business: bakery }]);

  expect(await f.reminders.sendDue(morning)).toEqual({ reminded: 0 });
  expect(await f.reminders.sendDue(morning + hour)).toEqual({ reminded: 1 });
  expect(f.sentIds()).toEqual([["late"]]);
});
