import posthog from "@/integrations/analytics/posthog";
import { useEffect, useState, useSyncExternalStore } from "react";
import { businessClaimDraftCheckFailedEvent } from "@tudomacae/advertiser-identity/businessAnalytics";
import { clearSentPreview, readSentDraft, useKeepsSentDraft, type SentDraft } from "./pageDraft";

export const unconfirmedDraftMessage = "Não conseguimos abrir agora o que você escreveu antes do pedido. Continua guardado neste aparelho; recarregue a página para tentar de novo.";

const subscribeToNothing = () => () => {};

/** The request that gave this account the page, or null. Past the limit the screen goes on without the draft. */
async function readApprovedRequest(businessId: string) {
  const response = await fetch(`/api/negocios/${encodeURIComponent(businessId)}/pedido-aprovado`, { signal: AbortSignal.timeout(3_000) });
  if (!response.ok) throw new Error("approved_request_unavailable");
  return (await response.json() as { request: string | null }).request;
}

/**
 * The draft of the approved request that a screen opens with: undefined until decided, null for none. Only a browser that keeps the draft of some request asks the server about it.
 * The choice is made once: another tab may write, publish or erase the stored draft, and swapping the edit form would drop what is typed in it.
 */
export function useOpeningDraft(businessId: string) {
  const keeps = useKeepsSentDraft(businessId);
  const hydrated = useSyncExternalStore(subscribeToNothing, () => true, () => false);
  const [draft, setDraft] = useState<SentDraft | null>();
  const [unconfirmed, setUnconfirmed] = useState(false);
  const checking = hydrated && draft === undefined && keeps;
  if (hydrated && draft === undefined && !checking) setDraft(null);
  useEffect(() => {
    if (!checking) return;
    let current = true;
    readApprovedRequest(businessId).then(
      (request) => {
        if (!current) return;
        // Whoever lost the answer to the send arrives here without passing by the open request, which clears the preview.
        if (request !== null) clearSentPreview(businessId, request);
        setDraft(request === null ? null : readSentDraft(businessId, request));
      },
      (error: unknown) => {
        if (!current) return;
        const failed = businessClaimDraftCheckFailedEvent({ businessId, reason: error instanceof DOMException && error.name === "TimeoutError" ? "timeout" : "request" });
        posthog.capture(failed.name, failed.properties);
        setUnconfirmed(true);
        setDraft(null);
      },
    );
    return () => {
      current = false;
    };
  }, [businessId, checking]);
  return { draft, checking, unconfirmed, forget: () => setDraft(null) };
}
