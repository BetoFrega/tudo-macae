"use client";

import { useEffect } from "react";
import { usePageDraft } from "./pageDraft";

/** After the request is sent, tells whoever sent it with a draft in this browser where to publish it. */
export function KeptDraftNote({ businessId, request }: { businessId: string; request: number | null }) {
  const { draft, stored } = usePageDraft(businessId);
  if (draft?.request !== request || !stored) return null;
  return (
    <span className="mt-3 block">
      O que você escreveu para a página continua guardado neste aparelho. Se o pedido for aprovado, abra o link do e-mail neste mesmo aparelho para revisar e publicar.
    </span>
  );
}

/** Unties the draft from a refused request, so it can go with the next one. */
export function RefusedRequestDraft({ businessId, request }: { businessId: string; request: number }) {
  const { draft, change } = usePageDraft(businessId);
  const tied = draft?.request === request;
  useEffect(() => {
    if (tied) change({ request: undefined });
  });
  return null;
}
