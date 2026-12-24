import { escapeHtml } from "./businessClaimMail";
import type { AuthenticationMail } from "./workerDependencies";

type AccountMail = Omit<AuthenticationMail, "to" | "from">;

/** Links in both e-mails last one hour: `expiresAt` in db/emailVerification.ts and db/passwordRecovery.ts. */
function accountMail(mail: { subject: string; opening: string; action: string; url: string; closing: string[] }): AccountMail {
  const paragraph = (line: string) => `<p>${escapeHtml(line)}</p>`;
  return {
    subject: mail.subject,
    text: [mail.opening, mail.url, ...mail.closing].join("\n"),
    html: `${paragraph(mail.opening)}<p><a href="${escapeHtml(mail.url)}">${escapeHtml(mail.action)}</a></p>${mail.closing.map(paragraph).join("")}`,
  };
}

export function emailConfirmationMail(url: string): AccountMail {
  return accountMail({
    subject: "Confirme seu e-mail no Tudo Macaé",
    opening: "Confirme que este e-mail é seu para usar sua conta no Tudo Macaé, o catálogo de negócios e anúncios de Macaé.",
    action: "Confirmar e-mail",
    url,
    closing: [
      "O link vale por 1 hora. Se ele vencer, entre na sua conta e peça outro.",
      "Se você não usou este e-mail no Tudo Macaé, ignore esta mensagem.",
    ],
  });
}

export function passwordRecoveryMail(url: string): AccountMail {
  return accountMail({
    subject: "Recupere o acesso ao Tudo Macaé",
    opening: "Recebemos um pedido para criar uma nova senha para a sua conta no Tudo Macaé.",
    action: "Criar nova senha",
    url,
    closing: [
      "O link vale por 1 hora e funciona uma única vez.",
      "Se você não fez este pedido, ignore esta mensagem. Sua senha continua a mesma.",
    ],
  });
}
