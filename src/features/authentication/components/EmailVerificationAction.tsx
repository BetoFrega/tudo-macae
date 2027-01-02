"use client";

import { EmailVerificationAction as SharedEmailVerificationAction } from "@tudomacae/authentication/ui";

const continuations = {
  publication: { label: "Continuar publicação" },
  ad: { label: "Voltar ao anúncio" },
  claim: { label: "Continuar o pedido", message: "Agora você já pode enviar o pedido da página." },
  report: { label: "Continuar a denúncia", message: "Agora você já pode enviar a denúncia com identificação. Suas respostas estão na aba em que você começou." },
} as const;
type Continuation = keyof typeof continuations;
const adMessage = "Seu anúncio continua como você deixou. A publicação só acontece quando você decidir publicar.";

/** Leads back to what the person was doing, through the verification screen that resolves its page. */
export function EmailVerificationAction({ code, ...ids }: { code: string } & Partial<Record<Continuation, string>>) {
  const given = (Object.keys(continuations) as Continuation[]).filter(name => ids[name]);
  const params = new URLSearchParams(given.map(name => [name, ids[name]!]));
  const next = given[0] && continuations[given[0]];
  const continuation = {
    href: `/minha-conta/verificar-email${params.size ? `?${params}` : ""}`,
    label: next?.label ?? "Ir para minha conta",
  };
  return <SharedEmailVerificationAction code={code} continuation={continuation} confirmationMessage={next && "message" in next ? next.message : adMessage} />;
}
