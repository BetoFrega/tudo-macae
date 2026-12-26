import { formatSaoPauloDateTime } from "@tudomacae/civil-time";
import type { SupportMessage } from "@tudomacae/support-inbox";
import { cn } from "@/lib/utils";
import { attachmentLabel, personName, replyStatusLabels } from "./presentation";
import type { OpenedConversation } from "./supportInbox";

function Message({ message, sender }: { message: SupportMessage; sender: string }) {
  const outgoing = message.direction === "outgoing";
  const attachment = attachmentLabel(message);
  return (
    <li className={cn(`
      max-w-[min(100%,36rem)] space-y-1 rounded-lg border border-border p-3
    `, outgoing
      ? `ml-auto border-primary bg-background`
      : `mr-auto bg-card`)}
    >
      <p className="text-sm font-medium wrap-anywhere">{sender}</p>
      {attachment && <p className="text-muted-foreground italic">{attachment}</p>}
      {message.text && <p className="wrap-anywhere whitespace-pre-wrap">{message.text}</p>}
      <p className="text-sm text-muted-foreground">
        <time dateTime={new Date(message.at).toISOString()}>{formatSaoPauloDateTime(message.at)}</time>
        {outgoing && (
          <>
            {" · "}
            <span className={message.status === "failed"
              ? `font-medium text-destructive`
              : undefined}
            >
              {replyStatusLabels[message.status]}
            </span>
          </>
        )}
      </p>
    </li>
  );
}

/** Oldest first, so the latest message sits next to the reply field. */
export function MessageList({ conversation }: { conversation: OpenedConversation }) {
  const senderOf = (message: SupportMessage) => message.direction === "incoming" ? personName(conversation) : `${conversation.authors[message.authorId] ?? "Conta removida"}, pelo Tudo Macaé`;
  return (
    <>
      {conversation.more && <p className="text-sm text-muted-foreground">{`Só as ${conversation.messages.length} mensagens mais recentes aparecem aqui.`}</p>}
      <ol aria-label="Mensagens" className="space-y-3">
        {conversation.messages.map(message => <Message key={message.id} message={message} sender={senderOf(message)} />)}
      </ol>
    </>
  );
}
