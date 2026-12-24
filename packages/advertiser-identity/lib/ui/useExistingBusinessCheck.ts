import { useCallback, useEffect, useRef, useState } from "react";
import { useWatch, type Control } from "react-hook-form";
import type { BusinessPublicData } from "../../business";
import { businessExistingPageCheckFailedEvent, businessExistingPageNoticeEvent } from "../../businessAnalytics";
import type { FormValues } from "./advertiserProfileFormValues";
import { minimumNameLength } from "../validation";
import { useIdentityIntegrations } from "./context";

const typingPauseMs = 500;
/** Longest a person waits for the check after asking to create; past it, creation goes on without the warning. */
const checkLimitMs = 3_000;

const spaceBelowHeaderPx = 8;

const checkTimedOut = new Error("The check for existing pages took too long");

function withinCheckLimit<T>(check: Promise<T>) {
  return Promise.race([check, new Promise<never>((_, reject) => setTimeout(() => reject(checkTimedOut), checkLimitMs))]);
}

const unanswered = (businesses: BusinessPublicData[], declinedIds: string[]) => businesses.filter(business => !declinedIds.includes(business.id));

/** Focuses the start of the warning and shows it below the sticky header, which covers over half the screen on a phone with enlarged text. */
function focusBelowHeader(notice: HTMLElement) {
  notice.focus({ preventScroll: true });
  notice.scrollIntoView({ block: "start", behavior: "instant" });
  const headerEnd = document.querySelector("[data-site-header]")?.getBoundingClientRect().bottom ?? 0;
  const covered = headerEnd + spaceBelowHeaderPx - notice.getBoundingClientRect().top;
  if (covered > 0) window.scrollBy({ top: -covered, behavior: "instant" });
}

/** Warns that pages without an owner may already describe the Business being registered. A failed check never blocks. */
export function useExistingBusinessCheck({ control, enabled, source }: { control: Control<FormValues>; enabled: boolean; source: string }) {
  const { capture, readClaimableBusinesses } = useIdentityIntegrations();
  const title = useWatch({ control, name: "title" });
  const name = title.trim();
  // The form counts the spaces around the name, so a name it accepts is always checked.
  const checkable = enabled && name !== "" && title.length >= minimumNameLength;
  /** Kept only while its name stays typed: the warning never describes another name, and a name typed again is checked again. */
  const [answer, setAnswer] = useState<{ name: string; found: BusinessPublicData[] } | null>(null);
  const runningCheck = useRef<Promise<BusinessPublicData[]> | null>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [declinedIds, setDeclinedIds] = useState<string[]>([]);
  const [stoppedCreation, setStoppedCreation] = useState<{ name: string } | null>(null);
  const noticeRef = useRef<HTMLElement>(null);
  const shownIds = useRef("");
  const businesses = checkable && answer?.name === name ? unanswered(answer.found, declinedIds) : [];
  const visibleIds = businesses.map(business => business.id).join(",");
  const matchCount = businesses.length;

  /** Typing and creation share the request already running for the name, so creation never outruns its answer. */
  const check = useCallback((checkedName: string) => {
    if (runningCheck.current) return runningCheck.current;
    const started = readClaimableBusinesses(checkedName);
    runningCheck.current = started;
    const finish = (found: BusinessPublicData[] | null) => {
      if (runningCheck.current !== started) return;
      runningCheck.current = null;
      setAnswer(found && { name: checkedName, found });
    };
    // The attempt to create repeats a failed check and reports its failure.
    started.then(finish, () => finish(null));
    return started;
  }, [readClaimableBusinesses, setAnswer]);

  useEffect(() => {
    if (!checkable) return;
    typingTimer.current = setTimeout(() => void check(name).catch(() => undefined), typingPauseMs);
    return () => {
      clearTimeout(typingTimer.current);
      runningCheck.current = null;
      setAnswer(null);
    };
  }, [check, checkable, name]);

  useEffect(() => {
    if (!visibleIds || shownIds.current === visibleIds) return;
    shownIds.current = visibleIds;
    const event = businessExistingPageNoticeEvent({ source, matchCount, outcome: "shown" });
    capture(event.name, event.properties);
  }, [capture, matchCount, source, visibleIds]);

  useEffect(() => {
    if (stoppedCreation && noticeRef.current) focusBelowHeader(noticeRef.current);
  }, [stoppedCreation]);

  async function businessesNamed() {
    try {
      return await withinCheckLimit(check(name));
    }
    catch (error) {
      const event = businessExistingPageCheckFailedEvent({ source, failure: error === checkTimedOut ? "timeout" : "request" });
      capture(event.name, event.properties);
      // Creation goes on, so an answer that arrives late must not open the warning over it.
      runningCheck.current = null;
      return [];
    }
  }

  return {
    businesses,
    noticeRef,
    answerRequired: stoppedCreation?.name === name,
    /** False after taking the person back to an unanswered warning. */
    async confirm() {
      if (!checkable) return true;
      // Left running, it would check again after a failure here and open the warning over the page being created.
      clearTimeout(typingTimer.current);
      // Without a warning on screen, the catalog is read again: a page may have appeared since the last answer.
      if (!businesses.length && !unanswered(await businessesNamed(), declinedIds).length) return true;
      setStoppedCreation({ name });
      return false;
    },
    claim(business: BusinessPublicData) {
      const event = businessExistingPageNoticeEvent({ source, matchCount, outcome: "claimed", businessId: business.id });
      capture(event.name, event.properties);
    },
    decline() {
      const event = businessExistingPageNoticeEvent({ source, matchCount, outcome: "continued" });
      capture(event.name, event.properties);
      setDeclinedIds([...declinedIds, ...businesses.map(business => business.id)]);
      setStoppedCreation(null);
    },
  };
}
