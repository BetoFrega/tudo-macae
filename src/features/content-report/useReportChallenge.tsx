"use client";

import { useCallback, useState } from "react";
import { TurnstileChallenge } from "@/features/authentication/components/TurnstileChallenge";

const siteKey = process.env["NEXT_PUBLIC_TURNSTILE_SITE_KEY"];

/** The check that a person, not a robot, is sending. Each token admits one attempt, so `renew` follows every refusal. */
export function useReportChallenge() {
  const [token, setToken] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const onUnavailable = useCallback(() => setUnavailable(true), []);
  return {
    token: token ?? undefined,
    /** Without a token the server refuses, unless the widget could not load and the emergency switch is on. */
    pending: siteKey !== undefined && token === null && !unavailable,
    widget: siteKey ? <TurnstileChallenge key={attempt} siteKey={siteKey} action="report" onToken={setToken} onUnavailable={onUnavailable} /> : null,
    renew() {
      setToken(null);
      setAttempt(count => count + 1);
    },
  };
}
