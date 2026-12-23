import { expect, test } from "vitest";
import { createBusinessClaimReminders, type WaitingBusinessClaim } from "../businessClaimReminder";
import type { BusinessClaim, ClaimedBusiness } from "../businessClaim";

const hour = 60 * 60 * 1000;
/** 09:00 in Macaé. */
const morning = Date.UTC(2026, 11, 23, 12);

function pendingClaim(submittedAt: number, claimantEmail = "ana@example.test"): BusinessClaim {
  return { id: `claim-${submittedAt}`, claimantId: "ana", claimantEmail, status: "pending", responsibleName: "Ana", evidence: { kind: "cnpj", cnpj: "11222333000181" }, submittedAt };
}

function fixture(claims: BusinessClaim[], options: { business?: ClaimedBusiness | null; failing?: string[]; administrators?: string[] } = {}) {
  const business = options.business === undefined ? { title: "Padaria", claimable: true, phones: [] } : options.business;
  const failing = new Set(options.failing);
  const days = new Set<string>();
  const sent: { to: string; waiting: WaitingBusinessClaim[] }[] = [];
  const reminders = createBusinessClaimReminders({
    store: {
      listPending: async () => [{ businessId: "padaria", ledger: { revision: 1, claims }, business }],
      reserveDay: async day => !days.has(day) && Boolean(days.add(day)),
      releaseDay: async (day) => {
        days.delete(day);
      },
    },
    administratorEmails: async () => options.administrators ?? ["a@admin.test", "b@admin.test"],
    send: async (to, waiting) => {
      if (failing.has(to)) throw new Error("provider down");
      sent.push({ to, waiting });
    },
    isTestAccount: email => email.endsWith("@tests.example"),
  });
  return { reminders, sent, failing };
}

test("each administrator hears once a day about a request that waited 24 hours, until it is decided", async () => {
  const f = fixture([pendingClaim(morning - 24 * hour)]);

  expect(await f.reminders.sendDue(morning)).toEqual({ requests: 1, sent: 2, failed: 0 });
  expect(f.sent).toEqual(["a@admin.test", "b@admin.test"].map(to => ({ to, waiting: [{ businessId: "padaria", title: "Padaria", waited: "há 24 horas" }] })));
  expect(await f.reminders.sendDue(morning + hour)).toEqual({ requests: 0, sent: 0, failed: 0 });
  expect(await f.reminders.sendDue(morning + 24 * hour)).toMatchObject({ sent: 2 });
});

test("nothing goes out before 24 hours, before 8 in Macaé, or without a request to decide", async () => {
  const quiet = { requests: 0, sent: 0, failed: 0 };
  expect(await fixture([pendingClaim(morning - 24 * hour + 1)]).reminders.sendDue(morning)).toEqual(quiet);
  expect(await fixture([pendingClaim(morning - 72 * hour)]).reminders.sendDue(morning - hour - 1)).toEqual(quiet);
  expect(await fixture([pendingClaim(morning - 72 * hour)]).reminders.sendDue(morning - hour)).toMatchObject({ sent: 2 });
  expect(await fixture([{ ...pendingClaim(morning - 72 * hour), status: "rejected" }]).reminders.sendDue(morning)).toEqual(quiet);
  expect(await fixture([pendingClaim(morning - 72 * hour)], { administrators: [] }).reminders.sendDue(morning)).toEqual(quiet);
});

test("test accounts and deleted Businesses are never announced", async () => {
  expect(await fixture([pendingClaim(morning - 72 * hour, "jornada@tests.example")]).reminders.sendDue(morning)).toMatchObject({ requests: 0 });
  expect(await fixture([pendingClaim(morning - 72 * hour)], { business: null }).reminders.sendDue(morning)).toMatchObject({ requests: 0 });
});

test("a day nobody received is tried again; a partial failure is reported and not repeated", async () => {
  const f = fixture([pendingClaim(morning - 72 * hour)], { failing: ["a@admin.test", "b@admin.test"] });
  expect(await f.reminders.sendDue(morning)).toEqual({ requests: 1, sent: 0, failed: 2 });
  f.failing.delete("b@admin.test");
  expect(await f.reminders.sendDue(morning + hour)).toEqual({ requests: 1, sent: 1, failed: 1 });
  expect(await f.reminders.sendDue(morning + 2 * hour)).toMatchObject({ sent: 0 });
});
