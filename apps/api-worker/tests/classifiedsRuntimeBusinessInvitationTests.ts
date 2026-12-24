import { expect, test } from "vitest";
import { createBusinessInvitations, type BusinessInvitationMessage, type BusinessInvitationStage } from "@tudomacae/advertiser-identity/businessInvitation";
import { createClassifiedsPersistence, createClassifiedsCapabilities } from "../classifieds";
import { createClassifiedsBusinessInvitationStore } from "../lib/db/classifiedsBusinessInvitations";
import { businessInvitationMail, businessInvitationReminderMail } from "../lib/businessInvitationMail";
import { businessInvitationRemindersReleased, businessInvitationsReleased } from "../lib/businessClaimRelease";
import { now, profile, save, classifiedsDatabase } from "./classifiedsRuntimeHarness";
import { noticeCause } from "../lib/noticeCause";

const claimable = (id: string, title: string) => {
  const { userId: _, ...body } = profile(id).body;
  return { kind: "profile", id, body: { ...body, title, claimable: true, source: { url: `https://source.test/${id}`, checkedAt: now } } };
};

/** The operator load statement from docs/agents/business-invitations.md. */
async function load(businessId: string, email: string) {
  await (await classifiedsDatabase()).prepare(`INSERT INTO classifieds_records (kind, namespace, id, body, version)
    VALUES ('operation', 'business_invitations', ?1, json_object('email', ?2, 'status', 'pending', 'createdAt', ?3, 'attempts', 0), lower(hex(randomblob(16))))
    ON CONFLICT(kind, namespace, id) DO NOTHING`).bind(businessId, email, now).run();
}

/** The operator reminder queue statement from docs/agents/business-invitations.md. */
async function queueReminder(businessId: string, sentBefore = now) {
  await (await classifiedsDatabase()).prepare(`UPDATE classifieds_records
    SET body = json_set(body, '$.reminder', json_object('status', 'pending', 'attempts', 0)), version = lower(hex(randomblob(16)))
    WHERE kind = 'operation' AND namespace = 'business_invitations' AND id = ?1
      AND json_extract(body, '$.status') = 'sent' AND json_extract(body, '$.sentAt') <= ?2
      AND json_extract(body, '$.reminder') IS NULL`).bind(businessId, sentBefore).run();
}

test("loaded invitations go out once, link the claim page, and an unsubscribe stops the address", async () => {
  await save(claimable("cafe", "Café com Arte"), claimable("bar", "Bar do Zé"), profile("owned"));
  await load("cafe", "dono@cafe.test");
  await load("owned", "dono@owned.test");
  await load("bar", "dono@cafe.test");
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  const sent: BusinessInvitationMessage[] = [];
  const invitations = createBusinessInvitations({
    store: createClassifiedsBusinessInvitationStore(persistence),
    send: async (message) => {
      sent.push(message);
    },
    failureCode: error => noticeCause([error]),
    now: () => now,
    newToken: () => `token-${sent.length + 1}`,
  });

  expect(await invitations.sendDue(1)).toEqual({ sent: 1, retrying: 0, failed: 0, skipped: 0 });
  expect(sent.map(message => [message.to, message.claimPath])).toEqual([["dono@cafe.test", "/negocio/bar/bar-do-ze/reivindicar"]]);
  const mail = businessInvitationMail(sent[0]!, "https://tudomacae.test");
  expect(mail.text).toContain("https://tudomacae.test/negocio/bar/bar-do-ze/reivindicar");
  expect(mail.text).toContain("https://tudomacae.test/convites/descadastrar/token-1");

  // A run that read "bar" before it went out loses the claim instead of sending it again.
  const stale = { email: "dono@cafe.test", status: "pending" as const, createdAt: now, attempts: 0 };
  expect(await createClassifiedsBusinessInvitationStore(persistence).claim("bar", stale, { ...stale, status: "sending", attempts: 1, token: "late" }, "invitation")).toBe(false);
  // A run that read "owned" as claimable before its owner was approved loses the claim.
  const owned = { ...stale, email: "dono@owned.test" };
  expect(await createClassifiedsBusinessInvitationStore(persistence).claim("owned", owned, { ...owned, status: "sending", attempts: 1, token: "owned" }, "invitation")).toBe(false);

  // A reload never resets an invitation that already went out.
  await load("bar", "dono@cafe.test");
  const anonymous = createClassifiedsCapabilities({ persistence, correlationId: "unsubscribe", now: () => now });
  expect(await anonymous.write("invitations.unsubscribe", { token: "unknown" })).toEqual({ unsubscribed: false });
  expect(await anonymous.write("invitations.unsubscribe", { token: "token-1" })).toEqual({ unsubscribed: true });
  // A run that checked the address before the unsubscribe committed still loses the claim.
  const cafe = { email: "dono@cafe.test", status: "pending" as const, createdAt: now, attempts: 0 };
  expect(await createClassifiedsBusinessInvitationStore(persistence).claim("cafe", cafe, { ...cafe, status: "sending", attempts: 1, token: "raced" }, "invitation")).toBe(false);

  expect(await invitations.sendDue(10)).toEqual({ sent: 0, retrying: 0, failed: 0, skipped: 2 });
  expect(sent).toHaveLength(1);
  const stored = await persistence.page({ kind: "operation", namespace: "business_invitations" });
  expect(Object.fromEntries(stored.items.map(item => [item.id, [item.body.status, item.body.skipReason]]))).toEqual({
    bar: ["sent", undefined], cafe: ["skipped", "suppressed"], owned: ["skipped", "not_claimable"],
  });
  const suppressions = await persistence.page({ kind: "operation", namespace: "email_suppressions" });
  expect(JSON.stringify(suppressions.items)).not.toContain("dono@cafe.test");
});

test("the invitation of a hidden Negócio waits for the restore without holding back the next one", async () => {
  const cafe = claimable("cafe", "Café com Arte");
  await save({ ...cafe, body: { ...cafe.body, moderation: { hiddenAt: now, rule: "misleading", reason: "Golpe" } } }, claimable("bar", "Bar do Zé"));
  await load("cafe", "dono@cafe.test");
  await load("bar", "dono@bar.test");
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  const sent: string[] = [];
  const store = createClassifiedsBusinessInvitationStore(persistence);
  const invitations = createBusinessInvitations({ store, send: async ({ to }) => void sent.push(to), failureCode: error => noticeCause([error]), now: () => now, newToken: () => `token-${sent.length + 1}` });

  const pending = { email: "dono@cafe.test", status: "pending" as const, createdAt: now, attempts: 0 };
  expect(await store.claim("cafe", pending, { ...pending, status: "sending", attempts: 1, token: "raced" }, "invitation")).toBe(false);
  expect(await invitations.sendDue(1)).toEqual({ sent: 1, retrying: 0, failed: 0, skipped: 0 });
  expect(sent).toEqual(["dono@bar.test"]);

  await save(cafe);
  expect(await invitations.sendDue(1)).toEqual({ sent: 1, retrying: 0, failed: 0, skipped: 0 });
  expect(sent).toEqual(["dono@bar.test", "dono@cafe.test"]);
});

test("a refused invitation stores the provider's code and waits for a retry", async () => {
  await save(claimable("cafe", "Café com Arte"));
  await load("cafe", "dono@cafe.test");
  const store = createClassifiedsBusinessInvitationStore(createClassifiedsPersistence({ database: await classifiedsDatabase() }));
  const invitations = createBusinessInvitations({
    store,
    // Cloudflare throws a plain Error and names the refusal in `code`.
    send: async () => {
      throw Object.assign(new Error("dono@cafe.test refused"), { code: "E_DAILY_LIMIT_EXCEEDED" });
    },
    failureCode: error => noticeCause([error]),
    now: () => now,
    newToken: () => "token-1",
  });

  expect(await invitations.sendDue(10)).toEqual({ sent: 0, retrying: 1, failed: 0, skipped: 0 });
  expect(await store.pending(10, "invitation")).toMatchObject([{ businessId: "cafe", invitation: { attempts: 1, failureCode: "E_DAILY_LIMIT_EXCEEDED" } }]);
});

test("a queued reminder goes out once to a sent invitation, with its unsubscribe link", async () => {
  await save(claimable("cafe", "Café com Arte"), claimable("bar", "Bar do Zé"));
  await load("cafe", "dono@cafe.test");
  await load("bar", "dono@bar.test");
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  const sent: [BusinessInvitationStage, BusinessInvitationMessage][] = [];
  const invitations = createBusinessInvitations({
    store: createClassifiedsBusinessInvitationStore(persistence),
    send: async (message, stage) => {
      sent.push([stage, message]);
    },
    failureCode: error => noticeCause([error]),
    now: () => now,
    newToken: () => `token-${sent.length + 1}`,
  });
  await queueReminder("cafe");
  expect(await invitations.sendDue(10, "reminder")).toEqual({ sent: 0, retrying: 0, failed: 0, skipped: 0 });

  await invitations.sendDue(10);
  // An invitation sent after the cutoff stays without a reminder.
  await queueReminder("cafe", now - 1);
  expect(await invitations.sendDue(10, "reminder")).toEqual({ sent: 0, retrying: 0, failed: 0, skipped: 0 });
  await queueReminder("cafe");
  // A second queue statement never resets a reminder already queued or sent.
  expect(await invitations.sendDue(10, "reminder")).toEqual({ sent: 1, retrying: 0, failed: 0, skipped: 0 });
  await queueReminder("cafe");
  expect(await invitations.sendDue(10, "reminder")).toEqual({ sent: 0, retrying: 0, failed: 0, skipped: 0 });

  const [stage, message] = sent.at(-1)!;
  expect(stage).toBe("reminder");
  expect(message).toMatchObject({ to: "dono@cafe.test", unsubscribeToken: sent.find(([, first]) => first.to === "dono@cafe.test")![1].unsubscribeToken });
  const mail = businessInvitationReminderMail(message, "https://tudomacae.test");
  expect(mail.subject).toBe("Lembrete: a página de Café com Arte no Tudo Macaé continua sem responsável");
  expect(mail.text).toContain("https://tudomacae.test/negocio/cafe/cafe-com-arte/reivindicar");
  expect(mail.text).toContain(`https://tudomacae.test/convites/descadastrar/${message.unsubscribeToken}`);
});

const flags = (values: Record<string, boolean | "error">) => ({
  getBooleanDetails: async (key: string, fallback: boolean) =>
    values[key] === "error" ? { value: fallback, errorCode: "GENERAL" } : { value: values[key] ?? fallback },
});

test("invitations go out only while the invitation flag is on", async () => {
  expect(await businessInvitationsReleased(flags({ "business-invitation-email": true }))).toBe(true);
  expect(await businessInvitationsReleased(flags({}))).toBe(false);
  expect(await businessInvitationsReleased(flags({ "business-invitation-email": "error" }))).toBe(false);
  expect(await businessInvitationsReleased(undefined)).toBe(false);
});

test("reminders go out only while both the photo and the reminder flags are on", async () => {
  expect(await businessInvitationRemindersReleased(flags({ "business-claim-photo": true, "business-invitation-reminder-email": true }))).toBe(true);
  // The reminder offers photo proof, so it waits for photos to be released.
  expect(await businessInvitationRemindersReleased(flags({ "business-invitation-reminder-email": true }))).toBe(false);
  expect(await businessInvitationRemindersReleased(flags({ "business-invitation-email": true }))).toBe(false);
  expect(await businessInvitationRemindersReleased(flags({ "business-claim-photo": true, "business-invitation-reminder-email": "error" }))).toBe(false);
});
