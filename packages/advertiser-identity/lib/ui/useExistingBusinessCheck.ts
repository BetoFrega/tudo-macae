import { useEffect, useRef, useState } from "react";
import { useWatch, type Control } from "react-hook-form";
import type { BusinessPublicData } from "../../business";
import { businessExistingPageCheckFailedEvent, businessExistingPageNoticeEvent } from "../../businessAnalytics";
import type { FormValues } from "./advertiserProfileFormValues";
import { useIdentityIntegrations } from "./context";

const typingPauseMs = 500;
/** Longest a person waits for the check after asking to create; past it, creation goes on without the warning. */
const checkLimitMs = 3_000;

const unanswered = (businesses: BusinessPublicData[], declinedIds: string[]) => businesses.filter(business => !declinedIds.includes(business.id));

/** Warns that pages without an owner may already describe the Business being registered. A failed check never blocks. */
export function useExistingBusinessCheck({ control, enabled, source }: { control: Control<FormValues>; enabled: boolean; source: string }) {
  const { capture, readClaimableBusinesses } = useIdentityIntegrations();
  const name = useWatch({ control, name: "title" }).trim();
  const [checked, setChecked] = useState<{ name: string; businesses: BusinessPublicData[] } | null>(null);
  const [blockedAttempts, setBlockedAttempts] = useState(0);
  const noticeRef = useRef<HTMLElement>(null);
  const shownIds = useRef("");
  const [declinedIds, setDeclinedIds] = useState<string[]>([]);
  /** Read by `confirm` after its wait, during which the person may decline. */
  const latestDeclinedIds = useRef(declinedIds);
  const businesses = enabled && name && checked ? unanswered(checked.businesses, declinedIds) : [];
  const visibleIds = businesses.map(business => business.id).join(",");
  const matchCount = businesses.length;

  useEffect(() => {
    if (!enabled || !name) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      readClaimableBusinesses(name, controller.signal).then(
        found => controller.signal.aborted || setChecked({ name, businesses: found }),
        // The attempt to create repeats an unfinished check and reports its failure.
        () => undefined,
      );
    }, typingPauseMs);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [enabled, name, readClaimableBusinesses]);

  useEffect(() => {
    if (!visibleIds || shownIds.current === visibleIds) return;
    shownIds.current = visibleIds;
    const event = businessExistingPageNoticeEvent({ source, matchCount, outcome: "shown" });
    capture(event.name, event.properties);
  }, [capture, matchCount, source, visibleIds]);

  useEffect(() => {
    if (blockedAttempts) noticeRef.current?.focus();
  }, [blockedAttempts]);

  async function businessesNamed() {
    if (checked?.name === name) return checked.businesses;
    try {
      const found = await readClaimableBusinesses(name, AbortSignal.timeout(checkLimitMs));
      setChecked({ name, businesses: found });
      return found;
    }
    catch (error) {
      const timedOut = error instanceof DOMException && error.name === "TimeoutError";
      const event = businessExistingPageCheckFailedEvent({ source, failure: timedOut ? "timeout" : "request" });
      capture(event.name, event.properties);
      return [];
    }
  }

  return {
    businesses,
    noticeRef,
    answerRequired: blockedAttempts > 0,
    /** False after taking the person back to an unanswered warning. */
    async confirm() {
      if (!enabled || !unanswered(await businessesNamed(), latestDeclinedIds.current).length) return true;
      setBlockedAttempts(attempts => attempts + 1);
      return false;
    },
    claim(business: BusinessPublicData) {
      const event = businessExistingPageNoticeEvent({ source, matchCount, outcome: "claimed", businessId: business.id });
      capture(event.name, event.properties);
    },
    decline() {
      const event = businessExistingPageNoticeEvent({ source, matchCount, outcome: "continued" });
      capture(event.name, event.properties);
      latestDeclinedIds.current = [...declinedIds, ...businesses.map(business => business.id)];
      setDeclinedIds(latestDeclinedIds.current);
      setBlockedAttempts(0);
    },
  };
}
