"use client";

import { useEffect } from "react";
import { clearSentPreview, returnRefusedDraft, useStoredSentDraft } from "./pageDraft";

/** After the request is open, tells whoever sent it with a draft in this browser where to publish it. */
export function KeptDraftNote({ businessId, request }: { businessId: string; request: string }) {
  const stored = useStoredSentDraft(businessId, request);
  useEffect(() => clearSentPreview(businessId, request), [businessId, request]);
  if (!stored) return null;
  return (
    <span className="mt-3 block">
      O que você escreveu para a página continua guardado neste aparelho. Se o pedido for aprovado, abra o link do e-mail neste mesmo aparelho para revisar e publicar.
    </span>
  );
}

export function RefusedRequestDraft({ businessId, request }: { businessId: string; request: string | undefined }) {
  useEffect(() => {
    if (request) returnRefusedDraft(businessId, request);
  }, [businessId, request]);
  return null;
}
