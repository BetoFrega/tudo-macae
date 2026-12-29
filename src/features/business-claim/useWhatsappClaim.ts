import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { OfferedWhatsappClaim } from "@tudomacae/advertiser-identity/businessClaimWhatsapp";
import { startWhatsappClaim } from "./actions";
import { copyDraftToSend } from "./pageDraft";
import { readWhatsappClaimFromBrowser, SignedOut } from "./readWhatsappClaim";

export type WhatsappClaimCheck = "checking" | "not_received" | "failed";

const checkEveryMs = 5_000;

/** `ended` until the person signs in again, then `restoring` until the site answers for that account; `unrestored` when it did not. */
export type WhatsappClaimSession = "active" | "ended" | "restoring" | "unrestored";

/**
 * While the request waits, the page checks it when the person comes back from WhatsApp and every few seconds in view.
 * `claim` turns `null` when the site stops offering the path; that and a `session` that is not active end the checks.
 * When another account answers, the page renders again for it and nothing of this one is shown.
 */
export function useWhatsappClaim({ businessId, accountId, initial }: { businessId: string; accountId: string; initial: NonNullable<OfferedWhatsappClaim> }) {
  const router = useRouter();
  const [claim, setClaim] = useState<OfferedWhatsappClaim>(initial);
  const [check, setCheck] = useState<WhatsappClaimCheck>();
  const [session, setSession] = useState<WhatsappClaimSession>("active");
  const [startError, setStartError] = useState<string>();
  const [starting, startTransition] = useTransition();
  const current = useRef<AbortController>(undefined);
  const waiting = session === "active" && claim?.owner === false && claim.request?.status === "waiting";

  const read = useCallback(async () => {
    const controller = new AbortController();
    current.current = controller;
    try {
      const next = await readWhatsappClaimFromBrowser(businessId, controller.signal);
      if (controller.signal.aborted) return false;
      if (next.accountId !== accountId) {
        setSession("restoring");
        router.refresh();
        return false;
      }
      setClaim(next.claim);
      setSession("active");
      return true;
    }
    catch (error) {
      if (!(error instanceof SignedOut)) throw error;
      setSession("ended");
      return false;
    }
    finally {
      if (current.current === controller) current.current = undefined;
    }
  }, [businessId, accountId, router]);

  /** Replaces a background check in flight, never the reverse; a second tap waits for the first. */
  async function checkNow() {
    if (check === "checking") return;
    current.current?.abort();
    setCheck("checking");
    const outcome = await read().then(finished => (finished ? "not_received" as const : undefined), () => "failed" as const);
    setCheck(outcome);
  }

  function resume() {
    setSession("restoring");
    setCheck(undefined);
    read().catch(() => setSession("unrestored"));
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

  // The copy leaves the preview as it is: the person may still ask for a review, which takes the draft from there.
  const start = () => startTransition(async () => {
    const operationId = crypto.randomUUID();
    const draft = copyDraftToSend(businessId, operationId);
    const result = await startWhatsappClaim(businessId, accountId, operationId);
    // After an error the request may be open with only its answer lost, so the copy stays.
    if (result.status === "closed" || result.status === "other_session") draft.discard();
    setCheck(undefined);
    setStartError(result.status === "error" ? result.message : undefined);
    if (result.status === "answered") setClaim(result.claim);
    if (result.status === "closed") setClaim({ ...initial, owner: result.owner, claimable: false, numbers: [], request: null });
    if (result.status === "other_session") resume();
  });
  return { claim, session, resume, check, checkNow, start, starting, startError };
}
