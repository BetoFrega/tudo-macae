import type { BusinessClaimNotice } from "@tudomacae/advertiser-identity/businessClaim";
import type { WaitingBusinessClaim } from "@tudomacae/advertiser-identity/businessClaimReminder";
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

/** The queue scrolls to the request this names; `/admin/reivindicacoes` renders the same id. */
function reviewUrl(businessId: string, publicOrigin: string) {
  return new URL(`/admin/reivindicacoes#pedido-${encodeURIComponent(businessId)}`, publicOrigin).href;
}

/** The daily reminder of requests nobody decided; like the first notice, it names only the Business. */
export function businessClaimReminderMail(to: string, waiting: readonly WaitingBusinessClaim[], publicOrigin: string): BusinessClaimMail {
  const one = waiting.length === 1;
  const items = waiting.map(entry => ({ title: entry.title || "Negócio sem nome", waited: entry.waited, url: reviewUrl(entry.businessId, publicOrigin) }));
  const opening = one ? "Este pedido para assumir um negócio espera a sua decisão:" : "Estes pedidos para assumir negócios esperam a sua decisão:";
  const closing = "Você recebe este lembrete uma vez por dia, até alguém decidir.";
  return {
    to,
    subject: one ? `${items[0]!.title} espera a sua decisão ${items[0]!.waited}` : `${items.length} pedidos de negócios esperam a sua decisão`,
    text: [opening, ...items.map(item => `${item.title}, enviado ${item.waited}\n${item.url}`), closing].join("\n\n"),
    html: `<p>${opening}</p><ul>${items.map(item => `<li><a href="${escapeHtml(item.url)}">${escapeHtml(item.title)}</a>, enviado ${item.waited}</li>`).join("")}</ul><p>${closing}</p>`,
  };
}

/** Points each administrator to the request in the review queue; the claimant's identity and evidence stay in /admin, out of the inbox. */
function administratorMails(notice: Extract<BusinessClaimNotice, { audience: "administrators" }>, title: string, publicOrigin: string, administratorEmails: readonly string[]): BusinessClaimMail[] {
  const url = reviewUrl(notice.businessId, publicOrigin);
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
