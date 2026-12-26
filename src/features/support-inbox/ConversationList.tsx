import Link from "next/link";
import { formatElapsedTime } from "@tudomacae/civil-time";
import type { SupportConversationSummary, SupportMessage } from "@tudomacae/support-inbox";
import { attachmentLabel, conversationPath, personName } from "./presentation";

function preview(message: SupportMessage) {
  const content = [attachmentLabel(message), message.text].filter(Boolean).join(": ");
  return message.direction === "outgoing" ? `Tudo Macaé: ${content}` : content;
}

/** Waiting conversations come first, the longest wait on top. */
export function ConversationList({ conversations, now }: { conversations: SupportConversationSummary[]; now: number }) {
  return (
    <ul className="divide-y divide-border rounded-lg border border-border">
      {conversations.map(conversation => (
        <li key={conversation.id} className="space-y-1 p-4">
          <Link
            href={conversationPath(conversation.id)}
            className="
              inline-flex min-h-11 max-w-full items-center font-medium
              text-primary underline underline-offset-4
            "
          >
            <span className="min-w-0 wrap-anywhere">{personName(conversation)}</span>
          </Link>
          <p className="line-clamp-2 wrap-anywhere">{preview(conversation.last)}</p>
          <p className="text-sm text-muted-foreground">
            {conversation.waitingSince === null
              ? `Última mensagem ${formatElapsedTime(conversation.lastMessageAt, now)}`
              : <strong className="font-medium text-foreground">{`Espera resposta ${formatElapsedTime(conversation.waitingSince, now)}`}</strong>}
          </p>
        </li>
      ))}
    </ul>
  );
}
