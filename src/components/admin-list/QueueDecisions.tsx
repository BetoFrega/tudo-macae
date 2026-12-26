"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";

const AnnounceDecision = createContext<(message: string) => void>(() => {});

export const useAnnounceDecision = () => useContext(AnnounceDecision);

/**
 * Holds the confirmation of the last decision above the queue. A decided item leaves the queue with its form,
 * so a message or focus kept inside the form would disappear with it.
 */
export function QueueDecisions({ children }: { children: React.ReactNode }) {
  const [decision, setDecision] = useState<{ message: string }>();
  const confirmation = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (decision) confirmation.current?.focus();
  }, [decision]);
  return (
    <AnnounceDecision value={message => setDecision({ message })}>
      {decision && (
        <p
          ref={confirmation}
          tabIndex={-1}
          className="
            rounded-lg border border-border bg-muted p-4 font-medium
            wrap-anywhere
          "
        >
          {decision.message}
        </p>
      )}
      {children}
    </AnnounceDecision>
  );
}
