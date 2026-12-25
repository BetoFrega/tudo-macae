"use client";

import { useEffect, useRef } from "react";
import { Button } from "@tudomacae/react-primitives/button";
import { startPageLeftWaiting, type NewPageDraft, type useNewPageDraft } from "./newPageDraft";
import { stepFocusId } from "./PreviewQuestions";

type PreviewStore = ReturnType<typeof useNewPageDraft>;

/** The name waits inside the draft in question. If another tab erases that draft, as it does when the photo arrives, the name starts the new page. */
export function useNameThatOutlivesTheChoice({ draft }: PreviewStore) {
  const shown = useRef<NewPageDraft>(null);
  useEffect(() => {
    if (!draft && shown.current) startPageLeftWaiting(shown.current);
    shown.current = draft;
  }, [draft]);
}

/** This browser keeps one draft, so a name typed for another business waits here until the person says which page to go on with. */
export function WhichPage({ title, otherTitle, published, store }: { title: string; otherTitle: string; published: boolean; store: PreviewStore }) {
  // The person may have cleared the name of the kept page.
  const keptPage = title ? `a página de ${title}` : "a página anterior";
  return (
    <div className="space-y-5 wrap-anywhere">
      <h1
        id={stepFocusId}
        tabIndex={-1}
        className="text-3xl font-semibold tracking-tight"
      >
        {published ? `Falta enviar a foto de ${title}` : "Você já começou outra página"}
      </h1>
      <p>
        {published
          ? `A página de ${title} já está publicada, mas a foto ainda está só neste aparelho. Se você começar outra página, a foto sai daqui. A página publicada não muda.`
          : `O que você escreveu para ${keptPage} está guardado neste aparelho. Se você começar outra página, isso sai daqui.`}
      </p>
      <div className="flex flex-col gap-3">
        <Button type="button" wrap size="lg" className="min-h-12" onClick={store.goOnWithKeptPage}>
          {published ? `Cuidar da foto de ${title}` : `Continuar ${keptPage}`}
        </Button>
        {!published && (
          <Button type="button" wrap variant="outline" className="min-h-11" onClick={store.renameKeptPage}>
            {`É o mesmo negócio: mudar o nome para ${otherTitle}`}
          </Button>
        )}
        <Button type="button" wrap variant="outline" className="min-h-11" onClick={store.startOtherPage}>
          {`Começar a página de ${otherTitle}`}
        </Button>
      </div>
    </div>
  );
}
