import type { BusinessClaimNotice } from "@tudomacae/advertiser-identity/businessClaim";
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

/** Tells the claimant the decision; the approved owner gets the link to their Business's welcome. A contested owner gets their own notice. */
export function businessClaimMail(notice: BusinessClaimNotice, publicOrigin: string): BusinessClaimMail {
  const title = notice.businessTitle || "o negócio";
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
