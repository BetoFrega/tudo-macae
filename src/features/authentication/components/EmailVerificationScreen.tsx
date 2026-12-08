"use client";

import { useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { EmailVerificationScreen as SharedEmailVerificationScreen, type EmailVerificationContent, type EmailVerificationOperations } from "@tudomacae/authentication/ui";
import { readEmailVerificationFromBrowser } from "../readAccountStatus";
import { correctEmailAddress, sendEmailVerification } from "../actions/emailVerification";

const destinationLabel = (destination: string) => destination.startsWith("/publicar?")
  ? "Continuar publicação"
  : destination.startsWith("/anuncio/") ? "Voltar ao anúncio" : destination.endsWith("/reivindicar") ? "Continuar o pedido" : "Ir para minha conta";
const adContent: EmailVerificationContent = {
  verifiedMessage: "Seu e-mail está confirmado. Você já pode publicar ou reativar anúncios.",
  unverifiedMessage: "Você pode preparar seu anúncio agora. Para publicá-lo, confirme que tem acesso a este e-mail.",
  defaultDestination: "/minha-conta/anuncios",
  destinationLabel,
};
const claimContent: EmailVerificationContent = {
  verifiedMessage: "Seu e-mail está confirmado. Você já pode enviar o pedido da página.",
  unverifiedMessage: "Para pedir a página do negócio, confirme que tem acesso a este e-mail. Depois de confirmar, volte à página do pedido para enviá-lo.",
  defaultDestination: "/minha-conta/anuncios",
  destinationLabel,
};
export function EmailVerificationScreen() {
  const params = useSearchParams();
  const publication = params.get("publication") ?? undefined;
  const ad = params.get("ad") ?? undefined;
  const claim = params.get("claim") ?? undefined;
  const operations = useMemo<EmailVerificationOperations>(() => ({
    read: () => readEmailVerificationFromBrowser({ publication, ad, claim }),
    send: () => sendEmailVerification({ publication, ad, claim }),
    correct: input => correctEmailAddress(input, { publication, ad, claim }),
  }), [publication, ad, claim]);
  return <SharedEmailVerificationScreen operations={operations} content={claim ? claimContent : adContent} />;
}
