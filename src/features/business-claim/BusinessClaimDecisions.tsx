"use client";

import { createContext, use, useEffect, useRef, useState } from "react";

const DecisionContext = createContext<(message: string) => void>(() => {});
export const useAnnounceDecision = () => use(DecisionContext);

/** Holds the last decision above the queue: a decided request leaves the page, so its own form cannot confirm it. The message takes focus, which the removed form would otherwise lose. */
export function BusinessClaimDecisions({ children }: { children: React.ReactNode }) {
  const [decision, setDecision] = useState<{ message: string }>();
  const notice = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (decision) notice.current?.focus();
  }, [decision]);
  return (
    <DecisionContext value={message => setDecision({ message })}>
      {decision && (
        <p
          ref={notice}
          role="status"
          tabIndex={-1}
          className="
            scroll-mt-48 rounded-lg border border-success p-4 font-medium
            md:scroll-mt-28
          "
        >
          {decision.message}
        </p>
      )}
      {children}
    </DecisionContext>
  );
}
