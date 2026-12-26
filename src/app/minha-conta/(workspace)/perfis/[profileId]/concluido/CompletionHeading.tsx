"use client";

import { useEffect, useRef, type ReactNode } from "react";

export function CompletionHeading({ children }: { children: ReactNode }) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <h1
      ref={headingRef}
      tabIndex={-1}
      className="text-2xl font-semibold wrap-anywhere"
    >
      {children}
    </h1>
  );
}
