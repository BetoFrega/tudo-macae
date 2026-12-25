import { expect, test } from "vitest";
import { conversationKeptMs, replyWindowMs, statusesReplacedBy, supportReplySchema, type SendOutcome, type SupportReplyOutcome } from "../index";
import { hour, inboxFor, now } from "./memoryInbox";

const reply = { conversationId: "conversation", replyId: "7f1f3a52-3c3c-4f0e-9a53-0d8a4f4ad001", text: "Bom dia!", seenUntil: now - hour };
const message = { whatsappId: "wamid.1", contact: { number: "5522999990000" }, kind: "text" as const, text: "Oi", at: now - hour };

test("administrators hear of a conversation only when it starts waiting", async () => {
  const first = inboxFor();
  await first.inbox.receive(message);
  expect(first.notices).toEqual([{ conversationId: "conversation", reason: "message" }]);

  const waiting = inboxFor({ waited: true });
  await waiting.inbox.receive(message);
  expect(waiting.notices).toEqual([]);
});

test("a message dated in the future counts from now, for the window and for how long it is kept", async () => {
  const { inbox, store } = inboxFor();
  await inbox.receive({ ...message, at: now + 10 * hour });
  expect(store.receive).toHaveBeenCalledWith({ ...message, at: now }, now + conversationKeptMs);
});

test.each<[SendOutcome, SupportReplyOutcome, boolean]>([
  [{ status: "sent", whatsappId: "wamid.reply" }, "sent", true],
  [{ status: "unconfirmed" }, "unconfirmed", false],
  [{ status: "failed", windowClosed: false }, "failed", false],
  [{ status: "failed", windowClosed: true }, "window_closed", false],
])("a send that ends as %o answers %s, and only an accepted one ends the wait", async (outcome, answer, settled) => {
  const { inbox, store } = inboxFor({ outcome });

  expect(await inbox.reply(reply, "admin")).toBe(answer);
  expect(store.finishReply).toHaveBeenCalledWith(reply.replyId, outcome);
  expect(store.settle.mock.calls).toEqual(settled ? [["conversation", reply.seenUntil]] : []);
});

test("nothing is sent after 24 hours, to an unknown conversation or for a repeated reply", async () => {
  const closed = inboxFor({ lastIncomingAt: now - replyWindowMs });
  expect(await closed.inbox.reply(reply, "admin")).toBe("window_closed");
  const open = inboxFor({ lastIncomingAt: now - replyWindowMs + 1 });
  expect(await open.inbox.reply(reply, "admin")).toBe("sent");
  const unknown = inboxFor();
  expect(await unknown.inbox.reply({ ...reply, conversationId: "other" }, "admin")).toBe("not_found");
  const repeated = inboxFor({ stored: true });
  expect(await repeated.inbox.reply(reply, "admin")).toBe("repeated");

  for (const { send } of [closed, unknown, repeated]) expect(send).not.toHaveBeenCalled();
});

test("an undelivered reply calls the administrators back, and no report undoes a delivery", async () => {
  const { inbox, notices } = inboxFor();
  await inbox.report({ whatsappId: "wamid.reply", status: "delivered" });
  await inbox.report({ whatsappId: "wamid.reply", status: "failed" });

  expect(notices).toEqual([{ conversationId: "conversation", reason: "undelivered" }]);
  for (const status of ["sent", "delivered", "failed"] as const) expect(statusesReplacedBy(status)).not.toContain("delivered");
});

test("a long list says that there is more", async () => {
  const { conversations, more } = await inboxFor().inbox.list();
  expect([conversations.length, more]).toEqual([100, true]);
});

test("a reply needs text that fits one WhatsApp message", () => {
  const messageFor = (text: string) => supportReplySchema.safeParse({ ...reply, text }).error?.issues[0]?.message;
  expect(messageFor("  \n")).toBe("Escreva a resposta.");
  expect(messageFor("a".repeat(4097))).toBe("A resposta pode ter até 4.096 caracteres.");
  expect(messageFor("a".repeat(4096))).toBeUndefined();
});
