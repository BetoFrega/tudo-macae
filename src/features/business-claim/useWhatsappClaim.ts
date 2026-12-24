import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import type { OfferedWhatsappClaim } from "@tudomacae/advertiser-identity/businessClaimWhatsapp";
import { startWhatsappClaim } from "./actions";
import { readWhatsappClaimFromBrowser, SignedOut } from "./readWhatsappClaim";

export type WhatsappClaimCheck = "checking" | "not_received" | "failed";

const checkEveryMs = 5_000;

/**
 * While the request waits, the page checks it when the person comes back from WhatsApp and every few seconds in view.
 * `claim` turns `null` when the site stops offering the path, and `signedOut` when the session ended; both end the checks.
 */
export function useWhatsappClaim(businessId: string, initial: NonNullable<OfferedWhatsappClaim>) {
  const [claim, setClaim] = useState<OfferedWhatsappClaim>(initial);
  const [check, setCheck] = useState<WhatsappClaimCheck>();
  const [signedOut, setSignedOut] = useState(false);
  const [startError, setStartError] = useState<string>();
  const [starting, startTransition] = useTransition();
  const current = useRef<AbortController>(undefined);
  const waiting = !signedOut && claim?.owner === false && claim.request?.status === "waiting";

  const read = useCallback(async () => {
    const controller = new AbortController();
    current.current = controller;
    try {
      const next = await readWhatsappClaimFromBrowser(businessId, controller.signal);
      if (!controller.signal.aborted) setClaim(next);
      return !controller.signal.aborted;
    }
    catch (error) {
      if (!(error instanceof SignedOut)) throw error;
      setSignedOut(true);
      return false;
    }
    finally {
      if (current.current === controller) current.current = undefined;
    }
  }, [businessId]);

  /** Replaces a background check in flight, never the reverse; a second tap waits for the first. */
  async function checkNow() {
    if (check === "checking") return;
    current.current?.abort();
    setCheck("checking");
    const outcome = await read().then(finished => (finished ? "not_received" as const : undefined), () => "failed" as const);
    setCheck(outcome);
  }

  function resume() {
    setSignedOut(false);
    void checkNow();
  }

  useEffect(() => {
    if (!waiting) return;
    const readInView = () => {
      // A background check that fails is repeated; only one the person asked for reports it.
      if (document.visibilityState === "visible" && !current.current) read().catch(() => {});
    };
    const timer = setInterval(readInView, checkEveryMs);
    document.addEventListener("visibilitychange", readInView);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", readInView);
      current.current?.abort();
    };
  }, [waiting, read]);

  const start = () => startTransition(async () => {
    const result = await startWhatsappClaim(businessId);
    setCheck(undefined);
    setStartError(result.status === "error" ? result.message : undefined);
    if (result.status === "started") setClaim(result.claim);
  });
  return { claim, signedOut, resume, check, checkNow, start, starting, startError };
}
