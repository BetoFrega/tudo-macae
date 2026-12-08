import type { BusinessInvitationMessage } from "@tudomacae/advertiser-identity/businessInvitation";
import { escapeHtml, type BusinessClaimMail } from "./businessClaimMail";

/** Site path of the confirmation page an unsubscribe link opens; the page asks before it suppresses the address. */
export function businessInvitationUnsubscribePath(token: string) {
  return `/convites/descadastrar/${encodeURIComponent(token)}`;
}

/** The product owner approves every change to this text before the next send (D-PdM-07). */
export function businessInvitationMail(message: BusinessInvitationMessage, publicOrigin: string): BusinessClaimMail {
  const title = message.businessTitle;
  return invitationMail(message, publicOrigin, `${title} já está no Tudo Macaé. Assuma a página do seu negócio`, [
    `Olá! ${title} aparece no Tudo Macaé, o catálogo de negócios e anúncios de Macaé. Montamos a página com informações públicas, e ela ainda não tem um responsável.`,
    "Assumir a página é gratuito. Depois de aprovado, você corrige telefone e WhatsApp, troca a foto, escolhe as categorias e publica anúncios em nome do negócio.",
    "Para pedir, entre com uma conta do Tudo Macaé e informe o CNPJ do negócio. Nossa equipe confere os dados e responde por e-mail.",
  ], "convites");
}

/** The single reminder after a delivered invitation; the product owner approves every change to this text before the next send. */
export function businessInvitationReminderMail(message: BusinessInvitationMessage, publicOrigin: string): BusinessClaimMail {
  const title = message.businessTitle;
  return invitationMail(message, publicOrigin, `Lembrete: a página de ${title} no Tudo Macaé continua sem responsável`, [
    `Olá! Há alguns dias escrevemos sobre a página de ${title} no Tudo Macaé, o catálogo de negócios e anúncios de Macaé. Ela continua sem um responsável. Este é o único lembrete que vamos enviar.`,
    "Assumir a página é gratuito. Crie uma conta no Tudo Macaé e confirme o e-mail pelo link que enviamos; o link traz você de volta ao pedido. Depois, informe o CNPJ do negócio ou, se não tiver CNPJ, envie a foto de um documento. Nossa equipe confere e responde por e-mail.",
    "Aprovado o pedido, você corrige telefone e WhatsApp, troca a foto, escolhe as categorias e publica anúncios em nome do negócio.",
  ], "mensagens");
}

function invitationMail(message: BusinessInvitationMessage, publicOrigin: string, subject: string, paragraphs: string[], unsubscribeNoun: string): BusinessClaimMail {
  const claimUrl = new URL(message.claimPath, publicOrigin).href;
  const unsubscribeUrl = new URL(businessInvitationUnsubscribePath(message.unsubscribeToken), publicOrigin).href;
  const title = message.businessTitle;
  const notice = `Encontramos este endereço no cadastro público de CNPJ da Receita Federal. Se você não quer mais receber ${unsubscribeNoun} do Tudo Macaé,`;
  const origin = `${notice} descadastre-se: ${unsubscribeUrl}`;
  return {
    to: message.to,
    subject,
    text: [...paragraphs, `Assumir a página: ${claimUrl}`, origin].join("\n\n"),
    html: [
      ...paragraphs.map(paragraph => `<p>${escapeHtml(paragraph)}</p>`),
      `<p><a href="${escapeHtml(claimUrl)}">Assumir a página de ${escapeHtml(title)}</a></p>`,
      `<p style="color:#555;font-size:13px">${escapeHtml(notice)} <a href="${escapeHtml(unsubscribeUrl)}">descadastre-se</a>.</p>`,
    ].join(""),
  };
}
