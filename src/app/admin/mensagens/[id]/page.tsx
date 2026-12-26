import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { formatElapsedTime, formatSaoPauloDateTime } from "@tudomacae/civil-time";
import { replyWindowMs } from "@tudomacae/support-inbox";
import { Button } from "@tudomacae/react-primitives/button";
import { ConversationActions } from "@/features/support-inbox/ConversationActions";
import { MessageList } from "@/features/support-inbox/MessageList";
import { formatWhatsappNumber, personName } from "@/features/support-inbox/presentation";
import { ReplyForm } from "@/features/support-inbox/ReplyForm";
import { supportInbox } from "@/features/support-inbox/supportInbox";
import { supportInboxVisible } from "@/integrations/support-inbox/visibility";

export const metadata: Metadata = { title: "Conversa do WhatsApp | Tudo Macaé" };

/** The admin layout already refuses non-administrators; the Worker rechecks the role on every call. */
export default async function SupportConversationPage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  if (!await supportInboxVisible()) notFound();
  const { value: conversation, readAt } = await supportInbox.read((await params).id);
  if (!conversation) notFound();
  const { id, name, number, lastIncomingAt, seenUntil, waitingSince } = conversation;
  const person = personName(conversation);
  const deadline = lastIncomingAt + replyWindowMs;
  return (
    // Analytics must not capture the name, number and messages shown here.
    <div className="ph-no-capture space-y-6">
      <Button asChild variant="outline" wrap className="min-h-11"><Link href="/admin/mensagens">Todas as mensagens</Link></Button>
      <div className="space-y-1">
        <h2 className="text-2xl font-semibold wrap-anywhere">{person}</h2>
        {name && number && <p className="text-muted-foreground">{formatWhatsappNumber(number)}</p>}
        <p className="text-muted-foreground">{waitingSince === null ? "Ninguém espera resposta." : `Espera resposta ${formatElapsedTime(waitingSince, readAt)}.`}</p>
      </div>
      <ConversationActions conversationId={id} person={person} seenUntil={seenUntil} waiting={waitingSince !== null} />
      <MessageList conversation={conversation} />
      {readAt < deadline
        ? <ReplyForm conversationId={id} seenUntil={seenUntil} deadline={formatSaoPauloDateTime(deadline)} />
        : (
            <p className="max-w-prose rounded-lg border border-border p-4">
              O WhatsApp só entrega respostas até 24 horas depois da última mensagem da pessoa, e esse prazo terminou. Se ela escrever de novo, você poderá responder aqui.
            </p>
          )}
    </div>
  );
}
