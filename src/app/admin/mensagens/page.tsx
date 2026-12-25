import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ConversationList } from "@/features/support-inbox/ConversationList";
import { supportInbox } from "@/features/support-inbox/supportInbox";
import { supportInboxVisible } from "@/integrations/support-inbox/visibility";

export const metadata: Metadata = { title: "Mensagens do WhatsApp | Tudo Macaé" };

/** The admin layout already refuses non-administrators; the Worker rechecks the role on every call. */
export default async function SupportConversationsPage({ searchParams }: { searchParams: Promise<{ apagada?: string | string[] }> }) {
  await connection();
  if (!await supportInboxVisible()) notFound();
  const [{ apagada }, { value, readAt }] = await Promise.all([searchParams, supportInbox.list()]);
  if (!value) notFound();
  const { conversations, more } = value;
  return (
    // Analytics must not capture the names, numbers and messages shown here.
    <div className="ph-no-capture space-y-6">
      <div>
        <h2 className="text-2xl font-semibold">Mensagens do WhatsApp</h2>
        <p className="mt-2 max-w-prose text-muted-foreground">
          O que as pessoas escrevem para o WhatsApp do Tudo Macaé. A resposta livre vale por 24 horas depois da última mensagem da pessoa, e cada conversa é apagada até 90 dias depois da última mensagem.
        </p>
      </div>
      {apagada === "1" && <p role="status" className="font-medium text-primary">A conversa foi apagada.</p>}
      {conversations.length === 0 ? <p>Nenhuma conversa guardada.</p> : <ConversationList conversations={conversations} now={readAt} />}
      {more && <p className="text-sm text-muted-foreground">{`Só ${conversations.length} conversas aparecem aqui, com as que esperam resposta primeiro.`}</p>}
    </div>
  );
}
