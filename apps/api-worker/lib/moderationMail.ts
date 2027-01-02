import { moderationRules, type ModerationNotice } from "@tudomacae/advertiser-identity/moderation";
import { escapeHtml, type BusinessClaimMail } from "./businessClaimMail";

type OwnerNotice = Extract<ModerationNotice, { audience: "owner" }>;
/** Deleted content has no page to ask a review from, so its owner writes to the address the Terms publish. */
export const contestAddress = "privacidade@tudomacae.com.br";

function restoredMail(what: string, { businessHidden, reason }: OwnerNotice, url: string) {
  const closing = [`Motivo: ${reason}`, `Veja na sua conta: ${url}`];
  if (!businessHidden) return { title: `Liberamos ${what} no Tudo Macaé`, lines: [`Liberamos ${what}. Ele pode aparecer de novo para quem visita o site.`, ...closing] };
  // The hidden Negócio still keeps this ad off the site, so nothing here may promise its return.
  const pending = businessHidden === "told" ? " Ele continua fora do site enquanto o negócio dele estiver oculto." : "";
  return { title: `Retiramos a ocultação d${what} no Tudo Macaé`, lines: [`Retiramos a ocultação d${what}.${pending}`, ...closing] };
}

function ownerMail(notice: OwnerNotice, to: string, publicOrigin: string): BusinessClaimMail {
  const url = new URL(notice.kind === "ad" ? "/minha-conta/anuncios" : "/minha-conta/perfis", publicOrigin).href;
  const subject = notice.title.trim() || (notice.kind === "ad" ? "seu anúncio" : "seu negócio");
  // A deletion also reaches personal profiles, which are no Negócio.
  const noun = notice.kind === "ad" ? "o anúncio" : notice.event === "deleted" ? "o perfil" : "o negócio";
  const what = `${noun} “${subject}”`;
  const why = [...(notice.rule ? [`Regra: ${moderationRules[notice.rule]}. Leia os Termos de Uso: ${new URL("/termos-e-condicoes", publicOrigin).href}`] : []), `Motivo: ${notice.reason}`];
  const contest = `Se você não concorda, abra sua conta e use “Pedir revisão”: ${url}`;
  const { title, lines } = {
    hidden: { title: `Ocultamos ${what} no Tudo Macaé`, lines: [
      notice.kind === "ad" ? `Ocultamos ${what}. Ele não aparece mais para quem visita o site.` : `Ocultamos ${what} e os anúncios dele. Eles não aparecem mais para quem visita o site.`,
      ...why, "Você ainda pode ver e editar tudo na sua conta. A publicação só volta quando a nossa equipe liberar.", contest] },
    kept: { title: `Mantivemos ${what} oculto no Tudo Macaé`, lines: [`Analisamos seu pedido de revisão e mantivemos ${what} oculto.`, ...why, contest] },
    photos_removed: { title: `Retiramos fotos d${what} no Tudo Macaé`, lines: [
      `Retiramos do site uma ou mais fotos d${what}. O texto e o contato continuam publicados.`, ...why,
      `Se você não concorda, peça a revisão escrevendo para ${contestAddress}.`] },
    photos_restored: { title: `Devolvemos fotos d${what} no Tudo Macaé`, lines: [
      `Devolvemos ao site uma ou mais fotos d${what}.`, `Motivo: ${notice.reason}`, `Veja na sua conta: ${url}`] },
    restored: restoredMail(what, notice, url),
    deleted: { title: `Excluímos ${what} do Tudo Macaé`, lines: [
      notice.kind === "ad" ? `Excluímos ${what}. Essa exclusão é definitiva.` : `Excluímos ${what} e os anúncios dele. Essa exclusão é definitiva.`,
      `Motivo: ${notice.reason}`, `Se você não concorda, escreva para ${contestAddress}.`] },
  }[notice.event];
  return { to, subject: title, text: lines.join("\n"), html: lines.map(line => `<p>${escapeHtml(line)}</p>`).join("") };
}

/** One message per recipient. The owner's text and the reason stay in /admin, out of the administrators' inboxes. */
export function moderationMails(notice: ModerationNotice, publicOrigin: string, recipients: readonly string[]): BusinessClaimMail[] {
  if (notice.audience === "owner") return recipients.map(to => ownerMail(notice, to, publicOrigin));
  const url = new URL(`/admin/${notice.kind === "ad" ? "anuncios" : "perfis"}/${encodeURIComponent(notice.id)}`, publicOrigin).href;
  const line = `O dono de “${notice.title}” pediu a revisão da ocultação no Tudo Macaé.`;
  return recipients.map(to => ({ to, subject: `Pedido de revisão: ${notice.title}`, text: `${line}\n${url}`,
    html: `<p>${escapeHtml(line)}</p><p><a href="${escapeHtml(url)}">Analisar o pedido</a></p>` }));
}

export type RoleChangeNotice = { actor: string; target: string; admin: boolean };
/** Every administrator hears when the group that can hide, delete and grant roles changes. */
export function administratorChangeMails(notice: RoleChangeNotice, publicOrigin: string, recipients: readonly string[]): BusinessClaimMail[] {
  const url = new URL("/admin/historico", publicOrigin).href;
  const line = notice.admin ? `${notice.actor} tornou ${notice.target} administrador do Tudo Macaé.` : `${notice.actor} retirou o papel de administrador de ${notice.target} no Tudo Macaé.`;
  const closing = "Se você não esperava essa mudança, confira o histórico e revise os papéis em Usuários.";
  return recipients.map(to => ({ to, subject: notice.admin ? "Novo administrador no Tudo Macaé" : "Um administrador foi removido no Tudo Macaé", text: `${line}\n${closing}\n${url}`,
    html: `<p>${escapeHtml(line)}</p><p>${escapeHtml(closing)}</p><p><a href="${escapeHtml(url)}">Abrir o histórico</a></p>` }));
}
