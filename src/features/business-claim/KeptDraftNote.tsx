"use client";

import { useEffect } from "react";
import { usePageDraft } from "./pageDraft";

/** After the request is sent, ties the draft of this browser to it and tells whoever wrote it where to publish it. A draft tied to another request stays out. */
export function KeptDraftNote({ businessId, request }: { businessId: string; request: number }) {
  const { draft, stored, change } = usePageDraft(businessId);
  const untied = draft !== null && draft.request === undefined;
  useEffect(() => {
    if (untied) change({ request });
  });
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
