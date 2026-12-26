"use client";

import { useEffect, useState } from "react";

/** A type the site finds in what the person wrote. None, late or failed are the same: the person picks from the list. */
export function useSuggestedType(text: string) {
  /** Kept with the text it came from: another tab may change what was written. */
  const [answer, setAnswer] = useState<{ text: string; area: string | null }>();
  useEffect(() => {
    const stop = new AbortController();
    async function ask() {
      const response = await fetch("/api/negocios/tipo-sugerido", { method: "POST", body: JSON.stringify({ text }), signal: stop.signal });
      if (!response.ok) throw new Error(`Type suggestion answered ${response.status}`);
      setAnswer({ text, area: (await response.json() as { area: string | null }).area });
    }
    ask().catch((error: unknown) => {
      if (!stop.signal.aborted) console.error("Business type suggestion failed", { reason: error instanceof Error ? error.message : "unknown" });
    });
    return () => stop.abort();
  }, [text]);
  return answer?.text === text ? answer.area : null;
}
