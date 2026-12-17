"use client";
import { useState } from "react";

/**
 * An activity area picked in the selector but not yet added keeps the form from
 * submitting: `block()` flags the error and focuses the add button.
 */
export function usePendingAreaSelection() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);

  return {
    fieldProps: {
      onPendingAreaSelectionChange(next: boolean) {
        setPending(next);
        setError(false);
      },
      pendingAreaSelectionError: error,
    },
    block(): boolean {
      if (!pending) return false;
      setError(true);
      document.getElementById("activity-area-add")?.focus();
      return true;
    },
  };
}
