"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ModerationOutcome } from "./moderationOutcome";

/** Shared submission state of the administrator's decision and the owner's review request. */
export function useModerationForm() {
  const router = useRouter();
  const [pending, setPending] = useState<string>();
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState("");

  async function submit(name: string, execute: () => Promise<ModerationOutcome>, confirmed: string) {
    setPending(name);
    setError("");
    setConfirmation("");
    try {
      const result = await execute();
      if (!result.success) {
        setError(result.error);
        return false;
      }
      setConfirmation(confirmed);
      router.refresh();
      return true;
    }
    catch {
      setError("Não foi possível concluir. Tente novamente.");
      return false;
    }
    finally {
      setPending(undefined);
    }
  }

  return { pending, error, confirmation, submit };
}
