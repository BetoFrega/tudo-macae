"use client";

import { useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { EmailVerificationScreen as SharedEmailVerificationScreen, type EmailVerificationContent, type EmailVerificationOperations } from "@tudomacae/authentication/ui";
import { readEmailVerificationFromBrowser } from "../readAccountStatus";
import { correctEmailAddress, sendEmailVerification } from "../actions/emailVerification";

function destinationLabel(destination: string) {
  if (destination.startsWith("/publicar?")) return "Continuar publicação";
  if (destination.startsWith("/anuncio/")) return "Voltar ao anúncio";
  if (destination.startsWith("/denunciar?")) return "Continuar a denúncia";
  return destination.endsWith("/reivindicar") ? "Continuar o pedido" : "Ir para minha conta";
}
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
const reportContent: EmailVerificationContent = {
  verifiedMessage: "Seu e-mail está confirmado. Você já pode enviar a denúncia com identificação.",
  unverifiedMessage: "Para denunciar com identificação, confirme que tem acesso a este e-mail. Depois de confirmar, volte a esta aba: suas respostas estão guardadas nela.",
  defaultDestination: "/minha-conta/anuncios",
  destinationLabel,
};
export function EmailVerificationScreen() {
  const params = useSearchParams();
  const publication = params.get("publication") ?? undefined;
  const ad = params.get("ad") ?? undefined;
  const claim = params.get("claim") ?? undefined;
  const report = params.get("report") ?? undefined;
  const operations = useMemo<EmailVerificationOperations>(() => ({
    read: () => readEmailVerificationFromBrowser({ publication, ad, claim, report }),
    send: () => sendEmailVerification({ publication, ad, claim, report }),
    correct: input => correctEmailAddress(input, { publication, ad, claim, report }),
  }), [publication, ad, claim, report]);
  return <SharedEmailVerificationScreen operations={operations} content={claim ? claimContent : report ? reportContent : adContent} />;
}
