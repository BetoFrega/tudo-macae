import type { SupportNotice } from "@tudomacae/support-inbox";
import { escapeHtml, type BusinessClaimMail } from "./businessClaimMail";

/** Points each administrator to the conversation; who wrote and what they said stay in /admin, out of the inbox. */
export function supportInboxMails({ conversationId, reason }: SupportNotice, publicOrigin: string, administratorEmails: readonly string[]): BusinessClaimMail[] {
  const url = new URL(`/admin/mensagens/${encodeURIComponent(conversationId)}`, publicOrigin).href;
  const { subject, line, link } = {
    message: { subject: "Nova mensagem no WhatsApp do Tudo Macaé", line: "Alguém escreveu para o WhatsApp do Tudo Macaé e espera resposta. A resposta pode ser enviada em até 24 horas.", link: "Ler e responder" },
    undelivered: { subject: "Uma resposta no WhatsApp não foi entregue", line: "O WhatsApp não entregou uma resposta do Tudo Macaé. A conversa voltou a esperar resposta.", link: "Abrir a conversa" },
  }[reason];
  // One message per administrator, so no administrator sees another's address.
  return administratorEmails.map(to => ({ to, subject, text: `${line}\n${url}`, html: `<p>${escapeHtml(line)}</p><p><a href="${escapeHtml(url)}">${link}</a></p>` }));
}
