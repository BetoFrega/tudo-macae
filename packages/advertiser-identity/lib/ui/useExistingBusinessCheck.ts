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
  /** Answers by the name that was checked, so the warning never describes a name that is no longer typed. */
  const [answers, setAnswers] = useState<ReadonlyMap<string, BusinessPublicData[]>>(new Map());
  const checks = useRef(new Map<string, Promise<BusinessPublicData[]>>());
  const typingTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [declinedIds, setDeclinedIds] = useState<string[]>([]);
  const [stoppedCreation, setStoppedCreation] = useState<{ name: string } | null>(null);
  const noticeRef = useRef<HTMLElement>(null);
  const shownIds = useRef("");
  const businesses = enabled ? unanswered(answers.get(name) ?? [], declinedIds) : [];
  const visibleIds = businesses.map(business => business.id).join(",");
  const matchCount = businesses.length;

  /** Typing and creation share one request per name, so creation never outruns an answer already on its way. */
  const check = useCallback((checkedName: string) => {
    const running = checks.current.get(checkedName);
    if (running) return running;
    const started = readClaimableBusinesses(checkedName);
    checks.current.set(checkedName, started);
    started.then(
      (answer) => {
        if (checks.current.get(checkedName) === started) setAnswers(known => new Map(known).set(checkedName, answer));
      },
      () => {
        // The attempt to create repeats a failed check and reports its failure.
        if (checks.current.get(checkedName) === started) checks.current.delete(checkedName);
      },
    );
    return started;
  }, [readClaimableBusinesses, setAnswers]);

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
    if (stoppedCreation) noticeRef.current?.focus();
  }, [stoppedCreation]);

  async function businessesNamed() {
    try {
      return await withinCheckLimit(check(name));
    }
    catch (error) {
      const event = businessExistingPageCheckFailedEvent({ source, failure: error === checkTimedOut ? "timeout" : "request" });
      capture(event.name, event.properties);
      // Creation goes on, so an answer that arrives late must not open the warning over it.
      checks.current.delete(name);
      return [];
    }
  }

  return {
    businesses,
    noticeRef,
    answerRequired: stoppedCreation?.name === name,
    /** False after taking the person back to an unanswered warning. */
    async confirm() {
      if (!enabled) return true;
      // Left running, it would check again after a failure here and open the warning over the page being created.
      clearTimeout(typingTimer.current);
      if (!unanswered(await businessesNamed(), declinedIds).length) return true;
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
