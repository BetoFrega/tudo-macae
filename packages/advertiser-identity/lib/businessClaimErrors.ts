/** Failures a claimant or reviewer can act on; each message is written for people. */
export type BusinessClaimField = "responsibleName" | "cnpj" | "photos" | "note" | "verification" | "reason";
export type BusinessClaimFieldErrors = Partial<Record<BusinessClaimField, string>>;

export const fieldMessages: Record<BusinessClaimField, string> = {
  responsibleName: "Informe seu nome, com até 120 caracteres.",
  cnpj: "Informe um CNPJ válido, com 14 dígitos.",
  photos: "Envie de 1 a 3 fotos em JPEG, PNG ou WebP, que somem até 900 KB.",
  note: "Use uma mensagem com até 500 caracteres.",
  verification: "Escolha como você confirmou o pedido, de acordo com a prova enviada.",
  reason: "Explique o motivo da recusa, com até 300 caracteres.",
};

/** A contest takes the page from its owner; only a call to the phones published before the transfer settles it. */
export const contestVerificationMessage = "Para tirar a página do dono atual, ligue para um telefone que o negócio publicava antes de ser assumido.";

export type BusinessClaimOutcome = "validation" | "authorization" | "unverified_email" | "not_claimable" | "conflict" | "limit" | "unavailable" | "owner";

export class BusinessClaimError extends Error {
  constructor(public readonly outcome: BusinessClaimOutcome, public readonly fieldErrors: BusinessClaimFieldErrors = {}) {
    super({
      validation: "Confira os campos do pedido.",
      authorization: "Você não pode fazer esta operação.",
      unverified_email: "Confirme o e-mail da sua conta antes de pedir para assumir um negócio.",
      not_claimable: "Este negócio não pode mais ser assumido.",
      conflict: "Os pedidos deste negócio mudaram. Recarregue antes de decidir.",
      limit: "Este negócio já tem pedidos demais em análise.",
      unavailable: "O envio de fotos não está disponível agora. Informe o CNPJ ou tente mais tarde.",
      owner: "Esta página já é administrada pela sua conta.",
    }[outcome]);
    this.name = "BusinessClaimError";
  }
}
