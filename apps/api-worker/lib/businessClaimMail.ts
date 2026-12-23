import { formatElapsedTime } from "@tudomacae/civil-time";
import type { BusinessClaimNotice, OverdueBusinessClaim } from "@tudomacae/advertiser-identity/businessClaim";
import type { AuthenticationMail } from "./workerDependencies";

export type BusinessClaimMail = Omit<AuthenticationMail, "from">;

/** Escapes text for an HTML e-mail body or attribute. */
export function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\"", "&quot;");
}

/** Tells a contested owner what happened to their page; nothing in it names the claimant. */
function ownerMail(notice: Extract<BusinessClaimNotice, { ownerEmail: string }>, title: string): BusinessClaimMail {
  const messages = {
    contested: {
      subject: `Alguém pediu para assumir ${title} no Tudo Macaé`,
      body: [`Outra pessoa pediu para assumir a página de ${title}, que hoje é administrada pela sua conta.`, "Nada muda na página enquanto a nossa equipe analisa o pedido. Podemos ligar para o telefone que o negócio publicava para confirmar quem é o dono."],
    },
    kept: {
      subject: `${title} continua com a sua conta`,
      body: [`Analisamos o pedido de outra pessoa para assumir ${title} e ele não foi aprovado.`, "A página continua administrada pela sua conta."],
    },
    lost: {
      subject: `${title} passou para outra conta no Tudo Macaé`,
      body: [`Analisamos o pedido de outra pessoa para assumir ${title} e confirmamos, por telefone, que ela responde pelo negócio.`, "A página e os anúncios dela passaram para a conta dessa pessoa. Se você acha que isso está errado, use o link “Contestar” na página do negócio."],
    },
  }[notice.outcome];
  return {
    to: notice.ownerEmail,
    subject: messages.subject,
    text: messages.body.join("\n"),
    html: messages.body.map(line => `<p>${escapeHtml(line)}</p>`).join(""),
  };
}

/** The review queue opened at one request; the web page reads `pedido`. */
function claimReviewUrl(claimId: string, publicOrigin: string) {
  const url = new URL("/admin/reivindicacoes", publicOrigin);
  url.searchParams.set("pedido", claimId);
  return url.href;
}

/** Points each administrator to the request in the review queue; the claimant's identity and evidence stay in /admin, out of the inbox. */
function administratorMails(notice: Extract<BusinessClaimNotice, { audience: "administrators" }>, title: string, publicOrigin: string, administratorEmails: readonly string[]): BusinessClaimMail[] {
  const url = claimReviewUrl(notice.claimId, publicOrigin);
  const message = {
    claim_opened: { subject: `Novo pedido para assumir ${title}`, line: `Alguém pediu para assumir a página de ${title} no Tudo Macaé.` },
    contest_opened: { subject: `Nova contestação de ${title}`, line: `Alguém contestou quem administra a página de ${title} no Tudo Macaé.` },
  }[notice.outcome];
  const closing = "O pedido espera a análise de um administrador.";
  // One message per administrator, so no administrator sees another's address.
  return administratorEmails.map(to => ({
    to,
    subject: message.subject,
    text: `${message.line}\n${closing}\n${url}`,
    html: `<p>${escapeHtml(message.line)}</p><p>${escapeHtml(closing)}</p><p><a href="${escapeHtml(url)}">Abrir o pedido</a></p>`,
  }));
}

/** The daily reminder of the requests nobody decided; like the first notice, it names only the Business. */
export function businessClaimReminderMails(claims: readonly OverdueBusinessClaim[], publicOrigin: string, administratorEmails: readonly string[], now: number): BusinessClaimMail[] {
  const items = claims.map(claim => ({
    line: `${claim.contest ? "Contestação" : "Pedido"} de ${claim.businessTitle || "um negócio"}, ${formatElapsedTime(claim.submittedAt, now)}`,
    url: claimReviewUrl(claim.claimId, publicOrigin),
  }));
  const subject = items.length === 1 ? "1 pedido de negócio espera sua decisão" : `${items.length} pedidos de negócio esperam sua decisão`;
  const opening = items.length === 1 ? "Este pedido está sem decisão há mais de 24 horas:" : "Estes pedidos estão sem decisão há mais de 24 horas:";
  const closing = "Este lembrete chega uma vez por dia até a decisão.";
  return administratorEmails.map(to => ({
    to,
    subject,
    text: [opening, ...items.map(item => `${item.line}\n${item.url}`), closing].join("\n\n"),
    html: `<p>${opening}</p><ul>${items.map(item => `<li><a href="${escapeHtml(item.url)}">${escapeHtml(item.line)}</a></li>`).join("")}</ul><p>${closing}</p>`,
  }));
}

/** Tells the claimant the decision; the approved owner gets the link to their Business's welcome. A contested owner gets their own notice, and administrators hear of each new request. */
export function businessClaimMails(notice: BusinessClaimNotice, publicOrigin: string, administratorEmails: readonly string[]): BusinessClaimMail[] {
  const title = notice.businessTitle || "o negócio";
  if ("audience" in notice) return administratorMails(notice, title, publicOrigin, administratorEmails);
  return [claimantOrOwnerMail(notice, title, publicOrigin)];
}

function claimantOrOwnerMail(notice: Exclude<BusinessClaimNotice, { audience: "administrators" }>, title: string, publicOrigin: string): BusinessClaimMail {
  if ("ownerEmail" in notice) return ownerMail(notice, title);
  if (notice.outcome === "approved") {
    const url = new URL(`/minha-conta/negocios/${encodeURIComponent(notice.businessId)}/assumido`, publicOrigin).href;
    return {
      to: notice.claimantEmail,
      subject: `Você agora administra ${title} no Tudo Macaé`,
      text: `Seu pedido para assumir ${title} foi aprovado. Agora a página é da sua conta.\n${url}`,
      html: `<p>Seu pedido para assumir ${escapeHtml(title)} foi aprovado. Agora a página é da sua conta.</p><p><a href="${escapeHtml(url)}">Ver próximos passos</a></p>`,
    };
  }
  const reason = notice.reason ? `\nMotivo: ${notice.reason}` : "";
  return {
    to: notice.claimantEmail,
    subject: `Seu pedido para assumir ${title} não foi aprovado`,
    text: `Seu pedido para assumir ${title} no Tudo Macaé não foi aprovado.${reason}`,
    html: `<p>Seu pedido para assumir ${escapeHtml(title)} no Tudo Macaé não foi aprovado.</p>${notice.reason ? `<p>Motivo: ${escapeHtml(notice.reason)}</p>` : ""}`,
  };
}
