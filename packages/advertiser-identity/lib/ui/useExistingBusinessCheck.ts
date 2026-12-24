import { useCallback, useEffect, useRef, useState } from "react";
import { useWatch, type Control } from "react-hook-form";
import type { BusinessPublicData } from "../../business";
import { businessExistingPageCheckFailedEvent, businessExistingPageNoticeEvent } from "../../businessAnalytics";
import type { FormValues } from "./advertiserProfileFormValues";
import { useIdentityIntegrations } from "./context";

const typingPauseMs = 500;
/** Longest a person waits for the check after asking to create; past it, creation goes on without the warning. */
const checkLimitMs = 3_000;

const checkTimedOut = new Error("The check for existing pages took too long");

function withinCheckLimit<T>(check: Promise<T>) {
  return Promise.race([check, new Promise<never>((_, reject) => setTimeout(() => reject(checkTimedOut), checkLimitMs))]);
}

const unanswered = (businesses: BusinessPublicData[], declinedIds: string[]) => businesses.filter(business => !declinedIds.includes(business.id));

/** Warns that pages without an owner may already describe the Business being registered. A failed check never blocks. */
export function useExistingBusinessCheck({ control, enabled, source }: { control: Control<FormValues>; enabled: boolean; source: string }) {
  const { capture, readClaimableBusinesses } = useIdentityIntegrations();
  const name = useWatch({ control, name: "title" }).trim();
  const [checked, setChecked] = useState<{ name: string; businesses: BusinessPublicData[] } | null>(null);
  const [blockedAttempts, setBlockedAttempts] = useState(0);
  const noticeRef = useRef<HTMLElement>(null);
  const shownIds = useRef("");
  const latestCheck = useRef<{ name: string; found: Promise<BusinessPublicData[]> } | null>(null);
  const claimed = useRef(false);
  const typingTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [declinedIds, setDeclinedIds] = useState<string[]>([]);
  /** Read by `confirm` after its wait, during which the person may decline. */
  const latestDeclinedIds = useRef(declinedIds);
  const businesses = enabled && name && checked ? unanswered(checked.businesses, declinedIds) : [];
  const visibleIds = businesses.map(business => business.id).join(",");
  const matchCount = businesses.length;

  /** Typing and creation share one request per name, so creation never outruns an answer already on its way. */
  const check = useCallback((checkedName: string) => {
    if (latestCheck.current?.name === checkedName) return latestCheck.current.found;
    const started = { name: checkedName, found: readClaimableBusinesses(checkedName) };
    latestCheck.current = started;
    started.found.then(
      (found) => {
        if (latestCheck.current === started) setChecked({ name: checkedName, businesses: found });
      },
      () => {
        // The attempt to create repeats a failed check and reports its failure.
        if (latestCheck.current === started) latestCheck.current = null;
      },
    );
    return started.found;
  }, [readClaimableBusinesses]);

  useEffect(() => {
    if (!enabled || !name) return;
    typingTimer.current = setTimeout(() => void check(name).catch(() => undefined), typingPauseMs);
    return () => clearTimeout(typingTimer.current);
  }, [check, enabled, name]);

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
    try {
      const found = await withinCheckLimit(check(name));
      setChecked({ name, businesses: found });
      return found;
    }
    catch (error) {
      const event = businessExistingPageCheckFailedEvent({ source, failure: error === checkTimedOut ? "timeout" : "request" });
      capture(event.name, event.properties);
      // Creation goes on, so an answer that arrives late must not open the warning over it.
      latestCheck.current = null;
      setChecked(null);
      return [];
    }
  }

  return {
    businesses,
    noticeRef,
    answerRequired: blockedAttempts > 0,
    /** False after taking the person back to an unanswered warning, or when they claimed a page during the wait. */
    async confirm() {
      if (!enabled) return true;
      claimed.current = false;
      // Left running, it would check again after a failure here and open the warning over the page being created.
      clearTimeout(typingTimer.current);
      const found = await businessesNamed();
      if (claimed.current) return false;
      if (!unanswered(found, latestDeclinedIds.current).length) return true;
      setBlockedAttempts(attempts => attempts + 1);
      return false;
    },
    claim(business: BusinessPublicData) {
      claimed.current = true;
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
