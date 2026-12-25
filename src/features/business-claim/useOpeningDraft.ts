import posthog from "posthog-js";
import { useEffect, useState, useSyncExternalStore } from "react";
import { businessClaimDraftCheckFailedEvent } from "@tudomacae/advertiser-identity/businessAnalytics";
import type { PageDraft } from "./pageDraft";

export const unconfirmedDraftMessage = "Não conseguimos abrir agora o que você escreveu antes do pedido. Continua guardado neste aparelho; recarregue a página para tentar de novo.";

const subscribeToNothing = () => () => {};

/** The request that gave this account the page, or null. Past the limit the screen goes on without the draft. */
async function readApprovedRequest(businessId: string) {
  const response = await fetch(`/api/negocios/${encodeURIComponent(businessId)}/pedido-aprovado`, { signal: AbortSignal.timeout(3_000) });
  if (!response.ok) throw new Error("approved_request_unavailable");
  return (await response.json() as { request: number | null }).request;
}

/**
 * The draft of the approved request that a screen opens with: undefined until decided, null for none. Only a browser that keeps a draft tied to a request asks the server about it.
 * The choice is made once: another tab may write, publish or erase the stored draft, and swapping the edit form would drop what is typed in it.
 */
export function useOpeningDraft(businessId: string, kept: PageDraft | null) {
  const hydrated = useSyncExternalStore(subscribeToNothing, () => true, () => false);
  const [draft, setDraft] = useState<PageDraft | null>();
  const [unconfirmed, setUnconfirmed] = useState(false);
  const checking = hydrated && draft === undefined && kept?.request !== undefined;
  if (hydrated && draft === undefined && !checking) setDraft(null);
  useEffect(() => {
    if (!checking) return;
    let current = true;
    readApprovedRequest(businessId).then(
      (request) => {
        if (current) setDraft(request === kept?.request ? kept : null);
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
  }, [businessId, checking, kept]);
  return { draft, checking, unconfirmed, forget: () => setDraft(null) };
}
