"use client";

import { EmailVerificationAction as SharedEmailVerificationAction } from "@tudomacae/authentication/ui";

/** A claim continuation leads back to the Business claim, through the verification screen that resolves its page. */
export function EmailVerificationAction({ code, publication, ad, claim }: { code: string; publication?: string; ad?: string; claim?: string }) {
  const params = new URLSearchParams();
  if (publication) params.set("publication", publication);
  if (ad) params.set("ad", ad);
  if (claim) params.set("claim", claim);
  const continuation = {
    href: `/minha-conta/verificar-email${params.size ? `?${params}` : ""}`,
    label: publication ? "Continuar publicação" : ad ? "Voltar ao anúncio" : claim ? "Continuar o pedido" : "Ir para minha conta",
  };
  const confirmationMessage = claim
    ? "Agora você já pode enviar o pedido da página."
    : "Seu anúncio continua como você deixou. A publicação só acontece quando você decidir publicar.";
  return <SharedEmailVerificationAction code={code} continuation={continuation} confirmationMessage={confirmationMessage} />;
}
