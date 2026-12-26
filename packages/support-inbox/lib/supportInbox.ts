import { z } from "zod";

const dayMs = 24 * 60 * 60 * 1000;
/** WhatsApp delivers a free-form reply only this long after the person's last message. */
export const replyWindowMs = dayMs;
/** The hourly maintenance deletes a conversation up to a day after this, within the Privacy Policy's 90 days from its last message. */
export const conversationKeptMs = 88 * dayMs;
/** WhatsApp's limit for one text message. */
export const supportReplyMaxLength = 4096;

export type SupportMessageKind = "text" | "image" | "video" | "audio" | "sticker" | "document" | "location" | "contacts" | "other";

/** `unconfirmed` until WhatsApp says whether it took the message. */
export type SupportReplyStatus = "unconfirmed" | "sent" | "delivered" | "failed";

/** WhatsApp may identify a person by number, by its own id, or by both. */
export interface ContactAddress { number?: string | undefined; userId?: string | undefined }

export interface IncomingMessage {
  /** WhatsApp's id, which makes a redelivered message a no-op. */
  whatsappId: string;
  contact: ContactAddress;
  name?: string | undefined;
  kind: SupportMessageKind;
  /** The text, or a file's caption; empty when there is none. */
  text: string;
  at: number;
}

export interface DeliveryReport {
  whatsappId: string;
  /** The reply's own id, which WhatsApp repeats; it finds a reply whose send never answered. */
  replyId?: string | undefined;
  status: Exclude<SupportReplyStatus, "unconfirmed">;
}

export type SupportMessage = { id: string; at: number; text: string } & (
  | { direction: "incoming"; kind: SupportMessageKind }
  | { direction: "outgoing"; status: SupportReplyStatus; authorId: string }
);

export interface SupportConversationSummary {
  id: string;
  name: string | null;
  number: string | null;
  lastMessageAt: number;
  /** When the person started waiting for an administrator; `null` when nobody needs to act. */
  waitingSince: number | null;
  last: SupportMessage;
}

export interface SupportConversationList { conversations: SupportConversationSummary[]; more: boolean }

export interface SupportConversation extends Omit<SupportConversationSummary, "last"> {
  lastIncomingAt: number;
  /** Where the latest received message stands in arrival order, which Meta's timestamps do not give. */
  seenUntil: number;
  /** Oldest first. */
  messages: SupportMessage[];
  /** Older messages exist beyond the ones listed. */
  more: boolean;
}

export type SendOutcome =
  | { status: "sent"; whatsappId: string }
  | { status: "failed"; windowClosed: boolean }
  | { status: "unconfirmed" };

export type SupportNotice = { conversationId: string; reason: "message" | "undelivered" };

export interface SupportInboxStore {
  /** Stores a message once and marks its conversation as waiting, atomically. Resolves with the conversation only when it was not waiting before. */
  receive(message: IncomingMessage, keptUntil: number): Promise<string | undefined>;
  /** Waiting conversations first, the longest wait on top; then the most recent. */
  list(limit: number): Promise<SupportConversationSummary[]>;
  read(id: string, limit: number): Promise<{ conversation: Omit<SupportConversation, "messages" | "more">; userId: string | null; messages: SupportMessage[] } | null>;
  countWaiting(): Promise<number>;
  /** Stores the reply as `unconfirmed`; `false` when this id is already stored. `seenUntil` is the conversation's when its author read it. */
  startReply(reply: { id: string; conversationId: string; text: string; authorId: string; at: number; seenUntil: number }, keptUntil: number): Promise<boolean>;
  /** Records the answer to a send; a delivery report that arrived first keeps its status. Atomically, an accepted reply that no report calls failed ends the wait, unless a message arrived after its `seenUntil`. */
  finishReply(id: string, outcome: SendOutcome): Promise<void>;
  /** Applies the report, atomically, when the reply is still in one of `replaces`. Confirming an `unconfirmed` reply ends the wait as `finishReply` does. A failure makes the conversation wait again; resolves with it only when it was not waiting before. */
  report(report: DeliveryReport, replaces: readonly SupportReplyStatus[], at: number): Promise<string | undefined>;
  /** Ends the wait unless a message arrived after `seenUntil`. */
  settle(conversationId: string, seenUntil: number): Promise<void>;
  delete(conversationId: string): Promise<void>;
}

/** WhatsApp may repeat reports or send them out of order; a later stage is never undone. */
const replaced: Record<DeliveryReport["status"], readonly SupportReplyStatus[]> = {
  sent: ["unconfirmed"],
  delivered: ["unconfirmed", "sent"],
  failed: ["unconfirmed", "sent"],
};
export const statusesReplacedBy = (status: DeliveryReport["status"]) => replaced[status];

export const seenConversationSchema = z.object({
  conversationId: z.string().min(1).max(64),
  /** The conversation's `seenUntil` on the administrator's screen, so an unseen message keeps waiting. */
  seenUntil: z.number().int().nonnegative(),
});
export const supportReplySchema = seenConversationSchema.extend({
  /** Made by the form; repeating it never sends twice. */
  replyId: z.uuid(),
  text: z.string().trim().min(1, "Escreva a resposta.").max(supportReplyMaxLength, `A resposta pode ter até ${supportReplyMaxLength.toLocaleString("pt-BR")} caracteres.`),
});
export type SupportReplyInput = z.infer<typeof supportReplySchema>;

export type SupportReplyOutcome = "sent" | "unconfirmed" | "failed" | "window_closed" | "not_found" | "repeated";

const listedConversations = 100;
const listedMessages = 200;

export function createSupportInbox({ store, send, notify, now }: {
  store: SupportInboxStore;
  /** Never throws for an answer it did not get: that is `unconfirmed`. */
  send(message: { to: ContactAddress; text: string; replyId: string }): Promise<SendOutcome>;
  /** Tells the administrators that a conversation started waiting; it reports its own failures. */
  notify(notice: SupportNotice): Promise<void>;
  now(): number;
}) {
  return {
    async receive(message: IncomingMessage) {
      const at = Math.min(message.at, now());
      const conversationId = await store.receive({ ...message, at }, at + conversationKeptMs);
      if (conversationId) await notify({ conversationId, reason: "message" });
    },
    async report(report: DeliveryReport) {
      const conversationId = await store.report(report, statusesReplacedBy(report.status), now());
      if (conversationId) await notify({ conversationId, reason: "undelivered" });
    },
    async list(): Promise<SupportConversationList> {
      const conversations = await store.list(listedConversations + 1);
      return { conversations: conversations.slice(0, listedConversations), more: conversations.length > listedConversations };
    },
    async read(id: string): Promise<SupportConversation | null> {
      const found = await store.read(id, listedMessages + 1);
      return found && { ...found.conversation, messages: found.messages.slice(-listedMessages), more: found.messages.length > listedMessages };
    },
    countWaiting: () => store.countWaiting(),
    async reply({ conversationId, replyId, text, seenUntil }: SupportReplyInput, authorId: string): Promise<SupportReplyOutcome> {
      const found = await store.read(conversationId, 1);
      if (!found) return "not_found";
      const at = now();
      if (at - found.conversation.lastIncomingAt >= replyWindowMs) return "window_closed";
      if (!await store.startReply({ id: replyId, conversationId, text, authorId, at, seenUntil }, at + conversationKeptMs)) return "repeated";
      const outcome = await send({ to: { number: found.conversation.number ?? undefined, userId: found.userId ?? undefined }, text, replyId });
      await store.finishReply(replyId, outcome);
      return outcome.status === "failed" && outcome.windowClosed ? "window_closed" : outcome.status;
    },
    settle: (conversationId: string, seenUntil: number) => store.settle(conversationId, seenUntil),
    delete: (conversationId: string) => store.delete(conversationId),
  };
}
