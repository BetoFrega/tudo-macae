import type { ContentReportNotice, ReportOutcome } from "@tudomacae/advertiser-identity/contentReport";
import { reportCategories } from "@tudomacae/advertiser-identity/reportCategories";
import { escapeHtml, type BusinessClaimMail } from "./businessClaimMail";
import { contestAddress } from "./moderationMail";

const nounOf = (notice: ContentReportNotice) => `${notice.kind === "ad" ? "o anúncio" : "o negócio"} “${notice.title.trim() || "sem título"}”`;
const outcomes: Record<ReportOutcome, (what: string) => string> = {
  kept: what => `Analisamos sua denúncia sobre ${what} e decidimos manter o conteúdo no site.`,
  photos: what => `Analisamos sua denúncia sobre ${what} e retiramos fotos do site. O restante continua publicado.`,
  hidden: what => `Analisamos sua denúncia sobre ${what} e ocultamos o conteúdo do site.`,
  removed: what => `Analisamos sua denúncia sobre ${what}. O conteúdo não está mais no site.`,
};

/** The marked photos that an earlier decision keeps, and what leaves, as the person is told both. */
function fateOfPhotos({ scheduled, staying }: Extract<ContentReportNotice, { event: "received" }>, publicOrigin: string) {
  const address = (path: string) => new URL(`/api/classifieds/photos/public/${encodeURIComponent(path)}?w=640`, publicOrigin).href;
  return [
    ...(scheduled ? [`${staying.length ? "As outras fotos" : "As fotos"} que você marcou saem do site em até 2 horas, mesmo antes da decisão.`] : []),
    ...(staying.length ? ["Já analisamos antes estas fotos que você marcou, então elas continuam no site até a nossa equipe decidir de novo:", ...staying.map(address)] : []),
  ];
}

function content(notice: ContentReportNotice, publicOrigin: string): { title: string; lines: string[] } {
  const what = nounOf(notice);
  if (notice.event === "urgent") return { title: `Denúncia urgente no Tudo Macaé: ${reportCategories[notice.category].label}`, lines: [
    `Chegou uma denúncia sobre ${what}.`,
    ...(notice.scheduled ? ["As fotos marcadas saem do site sozinhas em 1h45, se ninguém decidir antes."] : []),
    `Leia e decida: ${new URL("/admin/denuncias", publicOrigin).href}`] };
  if (notice.event === "received") return { title: "Recebemos sua denúncia no Tudo Macaé", lines: [
    `Recebemos sua denúncia sobre ${what}.`, "Nossa equipe vai analisar. Você recebe a decisão neste e-mail.",
    ...fateOfPhotos(notice, publicOrigin), "Quem publicou o conteúdo não recebe seu nome, seu contato nem o seu texto."] };
  return { title: "Decidimos sobre sua denúncia no Tudo Macaé", lines: [
    outcomes[notice.outcome](what), `Motivo: ${notice.reason}`, `Se você não concorda, escreva para ${contestAddress}.`] };
}

/** One message per recipient. What the person wrote stays in /admin, out of every inbox. */
export function contentReportMails(notice: ContentReportNotice, publicOrigin: string, recipients: readonly string[]): BusinessClaimMail[] {
  const { title, lines } = content(notice, publicOrigin);
  return recipients.map(to => ({ to, subject: title, text: lines.join("\n"), html: lines.map(line => `<p>${escapeHtml(line)}</p>`).join("") }));
}
