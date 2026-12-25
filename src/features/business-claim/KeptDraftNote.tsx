"use client";

import { useEffect } from "react";
import { returnRefusedDraft, useStoredSentDraft } from "./pageDraft";

/** After the request is sent, tells whoever sent it with a draft in this browser where to publish it. */
export function KeptDraftNote({ businessId, request }: { businessId: string; request: number | null }) {
  if (!useStoredSentDraft(businessId, request)) return null;
  return (
    <span className="mt-3 block">
      O que você escreveu para a página continua guardado neste aparelho. Se o pedido for aprovado, abra o link do e-mail neste mesmo aparelho para revisar e publicar.
    </span>
  );
}

export function RefusedRequestDraft({ businessId, request }: { businessId: string; request: number }) {
  useEffect(() => returnRefusedDraft(businessId, request), [businessId, request]);
  return null;
}
