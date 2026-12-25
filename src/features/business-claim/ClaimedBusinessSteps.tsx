"use client";

import Link from "next/link";
import { businessCanonicalPath } from "@tudomacae/advertiser-identity/businessPresentation";
import { Button } from "@tudomacae/react-primitives/button";
import { usePageDraft } from "./pageDraft";
import { unconfirmedDraftMessage, useOpeningDraft } from "./useOpeningDraft";

/** The next steps of a new owner. A draft kept in this browser for the approved request comes first and takes the main button. */
export function ClaimedBusinessSteps({ business }: { business: { id: string; title: string } }) {
  const { draft: kept } = usePageDraft(business.id);
  const { draft, checking, unconfirmed } = useOpeningDraft(business.id, kept);
  const editPath = `/minha-conta/perfis/${business.id}/editar`;
  return (
    <>
      {checking && <p role="status" className="mt-6">Procurando o que você escreveu antes do pedido…</p>}
      {unconfirmed && <p role="status" className="mt-6">{unconfirmedDraftMessage}</p>}
      {draft && (
        <section
          aria-label="O que você escreveu"
          className="mt-6 rounded-lg border border-border p-4"
        >
          <p className="text-lg/8">O que você escreveu antes do pedido está guardado. Ainda não está na página.</p>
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
        </section>
      )}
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
        {!draft && (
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
        )}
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
