"use server";

import { seenConversationSchema, supportReplySchema } from "@tudomacae/support-inbox";
import { requireAdministrator } from "@/features/authentication/requireAdministrator";
import { operationalContext } from "@/lib/operationalContext";
import type { ConversationResult, ReplyResult } from "./replyOutcome";
import { supportInbox } from "./supportInbox";

async function attempted<T>(operation: string, execute: () => Promise<T>): Promise<T | undefined> {
  try {
    return await execute();
  }
  catch (error) {
    console.error(JSON.stringify({ event: "support_inbox.failed", ...operationalContext(), route: "server-action:support-inbox", operation, outcome: "failed", cause: error instanceof Error ? error.name : "UnknownError" }));
    return undefined;
  }
}

export async function replyToConversation(input: unknown): Promise<ReplyResult> {
  await requireAdministrator();
  const reply = supportReplySchema.safeParse(input);
  if (!reply.success) return { status: "invalid", message: reply.error.issues[0]!.message };
  return { status: await attempted("reply", () => supportInbox.reply(reply.data)) ?? "unavailable" };
}

export async function settleConversation(input: unknown): Promise<ConversationResult> {
  await requireAdministrator();
  const seen = seenConversationSchema.safeParse(input);
  return { success: seen.success && await attempted("settle", () => supportInbox.settle(seen.data)) !== undefined };
}

export async function deleteConversation(input: unknown): Promise<ConversationResult> {
  await requireAdministrator();
  const conversationId = seenConversationSchema.shape.conversationId.safeParse(input);
  return { success: conversationId.success && await attempted("delete", () => supportInbox.delete(conversationId.data)) !== undefined };
}
