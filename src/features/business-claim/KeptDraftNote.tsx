"use client";

import { usePageDraft } from "./pageDraft";

/** After the request is sent, tells whoever wrote a draft in this browser where to publish it. */
export function KeptDraftNote({ businessId }: { businessId: string }) {
  const { draft, stored } = usePageDraft(businessId);
  if (!draft || !stored) return null;
  return (
    <span className="mt-3 block">
      O que você escreveu para a página continua guardado neste aparelho. Se o pedido for aprovado, abra o link do e-mail neste mesmo aparelho para revisar e publicar.
    </span>
  );
}
