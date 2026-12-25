import { cache } from "react";
import { connection } from "next/server";
import type { SupportConversation, SupportConversationList, SupportReplyInput, SupportReplyOutcome } from "@tudomacae/support-inbox";
import { workerProcedure } from "@/integrations/authentication/authority";
import { supportInboxVisible } from "@/integrations/support-inbox/visibility";

/** `authors` names, by account id, who wrote each reply; a removed account is absent. */
export type OpenedConversation = SupportConversation & { authors: Record<string, string> };

/** `readAt` dates the waiting times and the reply window. */
async function dated<T>(read: Promise<T>) {
  return { value: await read, readAt: Date.now() };
}

/** The API Worker holds the conversations and rechecks the administrator on every call. The reads resolve with `null` while it has no inbox, such as without the sending token. */
export const supportInbox = {
  list: () => dated(workerProcedure<SupportConversationList | null>("supportConversations", undefined)),
  read: (conversationId: string) => dated(workerProcedure<OpenedConversation | null>("supportConversation", { conversationId })),
  reply: (reply: SupportReplyInput) => workerProcedure<SupportReplyOutcome>("replyToSupportConversation", reply, true),
  settle: (seen: { conversationId: string; seenUntil: number }) => workerProcedure("settleSupportConversation", seen, true),
  delete: (conversationId: string) => workerProcedure("deleteSupportConversation", { conversationId }, true),
};

export const readWaitingCount = cache(async () => {
  await connection();
  return workerProcedure<number | null>("supportWaitingCount", undefined);
});

/** The flag alone is not enough: the API Worker also needs its settings. A count that could not be read keeps the area listed. */
export async function supportInboxAvailable() {
  return await supportInboxVisible() && await readWaitingCount().catch(() => 0) !== null;
}
