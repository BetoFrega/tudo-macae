import type { SupportReplyOutcome } from "@tudomacae/support-inbox";

/** `unavailable`: no answer came, so the same reply may be sent again without reaching the person twice. */
export type ReplyResult = { status: SupportReplyOutcome | "unavailable" } | { status: "invalid"; message: string };
export type ConversationResult = { success: boolean };
