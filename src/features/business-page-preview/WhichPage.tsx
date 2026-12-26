"use client";

import { Button } from "@tudomacae/react-primitives/button";
import type { useWaitingPage } from "./newPageDraft";
import { photoSentElsewhere, usePhotoDelivery } from "./photoDelivery";
import { stepFocusId } from "./PreviewQuestions";

interface WhichPageProps { draftId: string; title: string; otherTitle: string; published: boolean; choice: ReturnType<typeof useWaitingPage> }

/** This browser keeps one draft, so a name typed for another business waits here until the person says which page to go on with. */
export function WhichPage({ draftId, title, otherTitle, published, choice }: WhichPageProps) {
  const { state, act } = usePhotoDelivery(draftId);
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
      {published && state === "elsewhere" && <p role="status">{photoSentElsewhere}</p>}
      {(!published || state === "idle") && (
        <>
          <p>
            {published
              ? `A página de ${title} já está publicada, mas a foto ainda está só neste aparelho. Se você começar outra página, a foto sai daqui. A página publicada não muda.`
              : `O que você escreveu para ${keptPage} está guardado neste aparelho. Se você começar outra página, isso sai daqui.`}
          </p>
          <div className="flex flex-col gap-3">
            <Button type="button" wrap size="lg" className="min-h-12" onClick={choice.goOnWithKeptPage}>
              {published ? `Cuidar da foto de ${title}` : `Continuar ${keptPage}`}
            </Button>
            {!published && (
              <Button type="button" wrap variant="outline" className="min-h-11" onClick={choice.renameKeptPage}>
                {`É o mesmo negócio: mudar o nome para ${otherTitle}`}
              </Button>
            )}
            <Button type="button" wrap variant="outline" className="min-h-11" onClick={() => void act(choice.startOtherPage)}>
              {`Começar a página de ${otherTitle}`}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
