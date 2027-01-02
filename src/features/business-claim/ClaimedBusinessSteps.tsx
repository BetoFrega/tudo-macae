"use client";

import Link from "next/link";
import { businessCanonicalPath } from "@tudomacae/advertiser-identity/businessPresentation";
import { Button } from "@tudomacae/react-primitives/button";
import { unconfirmedDraftMessage, useOpeningDraft } from "./useOpeningDraft";

/** The next steps of a new owner. A draft kept in this browser for the approved request comes first and takes the main button. */
export function ClaimedBusinessSteps({ business }: { business: { id: string; title: string } }) {
  const { draft, checking, unconfirmed } = useOpeningDraft(business.id);
  const editPath = `/minha-conta/perfis/${business.id}/editar`;
  return (
    <>
      <section {...(draft ? { "aria-label": "O que você escreveu", "className": "mt-6 rounded-lg border border-border p-4" } : {})}>
        {/* The same region through every answer: screen readers announce a change in it, not a region that arrives with its text. */}
        <p
          role="status"
          className={draft
            ? "text-lg/8"
            : `
              mt-6
              empty:mt-0
            `}
        >
          {checking && "Procurando o que você escreveu antes do pedido…"}
          {unconfirmed && unconfirmedDraftMessage}
          {draft && "O que você escreveu antes do pedido está guardado. Ainda não está na página."}
        </p>
        {draft && (
          <Button
            asChild
            wrap
            className="
              mt-4 min-h-11 w-full
              sm:w-auto
            "
          >
            <Link href={editPath}>Revisar e publicar o que escrevi</Link>
          </Button>
        )}
      </section>
      <p className="mt-4 text-lg/8 text-muted-foreground">
        A página continua no catálogo com as informações de antes. Confira se estão certas e publique um anúncio para aparecer também nos Classificados.
      </p>
      <h2 className="mt-8 text-xl font-semibold">Próximos passos</h2>
      <ul className="
        mt-4 grid grid-cols-1 gap-3
        sm:grid-cols-2
      "
      >
        <li>
          <Button
            asChild
            wrap
            variant={draft ? "outline" : "default"}
            className="min-h-11 w-full"
          >
            <Link href="/publicar">Publicar o primeiro anúncio</Link>
          </Button>
        </li>
        {/* Stays with a draft too: the answer about it may arrive while this link holds the focus. */}
        <li>
          <Button
            asChild
            wrap
            variant="outline"
            className="min-h-11 w-full"
          >
            <Link href={editPath}>Conferir as informações</Link>
          </Button>
        </li>
        <li>
          <Button
            asChild
            wrap
            variant="outline"
            className="min-h-11 w-full"
          >
            <Link href={businessCanonicalPath(business)}>Ver a página pública</Link>
          </Button>
        </li>
        <li>
          <Button
            asChild
            wrap
            variant="outline"
            className="min-h-11 w-full"
          >
            <Link href="/minha-conta/perfis">Meus negócios</Link>
          </Button>
        </li>
      </ul>
    </>
  );
}
