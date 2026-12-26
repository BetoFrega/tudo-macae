import { formatPhoneNumber, normalizePhoneInput } from "@tudomacae/advertiser-identity/phonePresentation";
import type { SupportMessage, SupportMessageKind, SupportReplyStatus } from "@tudomacae/support-inbox";

export const conversationPath = (id: string) => `/admin/mensagens/${encodeURIComponent(id)}`;

/** WhatsApp gives the number with its country code; only a Brazilian one has a local form. */
export function formatWhatsappNumber(number: string) {
  const national = normalizePhoneInput(number);
  return national === number ? `+${number}` : formatPhoneNumber(national);
}

export const personName = ({ name, number }: { name: string | null; number: string | null }) => name ?? (number ? formatWhatsappNumber(number) : "Pessoa sem nome nem número");

const sentKinds: Record<Exclude<SupportMessageKind, "text">, string> = {
  image: "Enviou uma imagem", video: "Enviou um vídeo", audio: "Enviou um áudio", sticker: "Enviou uma figurinha", document: "Enviou um documento",
  location: "Enviou uma localização", contacts: "Enviou um contato", other: "Enviou algo que não aparece aqui",
};
/** What stands in for content the site does not receive; `undefined` for a plain text. */
export const attachmentLabel = (message: SupportMessage) => message.direction === "incoming" && message.kind !== "text" ? sentKinds[message.kind] : undefined;

export const replyStatusLabels: Record<SupportReplyStatus, string> = { unconfirmed: "Envio não confirmado", sent: "Enviada", delivered: "Entregue", failed: "Não entregue" };
