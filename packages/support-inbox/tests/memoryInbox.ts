import { vi } from "vitest";
import { createSupportInbox, type SendOutcome, type SupportInboxStore, type SupportNotice } from "../index";

export const now = 1_800_000_000_000;
export const hour = 60 * 60 * 1000;

/** The inbox over one conversation whose person last wrote `lastIncomingAt`; the D1 store has its own runtime tests. */
export function inboxFor({ lastIncomingAt = now - hour, outcome = { status: "sent", whatsappId: "wamid.reply" } as SendOutcome, waited = false, stored = false } = {}) {
  const store = {
    receive: vi.fn<SupportInboxStore["receive"]>(async () => waited ? undefined : "conversation"),
    list: vi.fn<SupportInboxStore["list"]>(async limit => Array.from({ length: limit }, (_, index) => ({ id: String(index), name: null, number: null, lastMessageAt: 0, waitingSince: null, last: { id: "m", at: 0, text: "Oi", direction: "incoming", kind: "text" } }))),
    read: vi.fn<SupportInboxStore["read"]>(async id => id === "conversation"
      ? { conversation: { id, name: "Ana", number: "5522999990000", lastIncomingAt, seenUntil: 1, lastMessageAt: lastIncomingAt, waitingSince: lastIncomingAt }, userId: "BR.1", messages: [] }
      : null),
    countWaiting: vi.fn(async () => 1),
    startReply: vi.fn<SupportInboxStore["startReply"]>(async () => !stored),
    finishReply: vi.fn<SupportInboxStore["finishReply"]>(async () => {}),
    report: vi.fn<SupportInboxStore["report"]>(async report => report.status === "failed" && !waited ? "conversation" : undefined),
    settle: vi.fn<SupportInboxStore["settle"]>(async () => {}),
    delete: vi.fn<SupportInboxStore["delete"]>(async () => {}),
  };
  const send = vi.fn(async () => outcome);
  const notices: SupportNotice[] = [];
  return { store, send, notices, inbox: createSupportInbox({ store, send, notify: async notice => void notices.push(notice), now: () => now }) };
}
