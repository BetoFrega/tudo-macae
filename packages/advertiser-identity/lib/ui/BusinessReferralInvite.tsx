"use client";

import { useId } from "react";
import { BusinessCreationButton } from "./BusinessCreationCta";

export interface BusinessReferralInviteProps {
  referrerTitle: string;
  signedIn: boolean;
  /** Id of the search field, on the same page, that finds an existing Business. */
  searchFieldId: string;
}

export function BusinessReferralInvite({ referrerTitle, signedIn, searchFieldId }: BusinessReferralInviteProps) {
  const titleId = useId();
  return (
    <section
      aria-labelledby={titleId}
      className="
        mb-6 rounded-xl bg-highlight-soft p-4 text-highlight-foreground
        sm:p-6
      "
    >
      <h2
        id={titleId}
        className="
          text-xl font-semibold tracking-tight wrap-anywhere
          sm:text-2xl
        "
      >
        {referrerTitle}
        {" convidou você para o Tudo Macaé"}
      </h2>
      <p className="mt-2 max-w-prose">
        Cadastre seu negócio no catálogo da cidade. É grátis.
        {!signedIn && " Você só precisa criar uma conta, com e-mail e senha."}
      </p>
      <div className="mt-4">
        <BusinessCreationButton sourceSurface="referral">Cadastrar meu negócio</BusinessCreationButton>
      </div>
      <p className="mt-4 text-sm">
        {"Seu negócio pode já ter página aqui. "}
        <a
          href={`#${searchFieldId}`}
          onClick={(event) => {
            const field = document.getElementById(searchFieldId);
            if (!field) return;
            event.preventDefault();
            field.focus();
          }}
          className="
            py-3 font-semibold underline underline-offset-4
            focus-visible:outline-2 focus-visible:outline-offset-4
            focus-visible:outline-highlight-ink
          "
        >
          Procure pelo nome
        </a>
        {" antes de cadastrar."}
      </p>
    </section>
  );
}
