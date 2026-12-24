"use client";
import { useState } from "react";
import type { ActivityArea } from "../../model";

/**
 * An activity area picked in the selector but not yet added is saved with the
 * others: `include()` returns the areas to submit and empties the selector.
 */
export function usePendingAreaSelection() {
  const [pending, setPending] = useState<ActivityArea | null>(null);
  const [selectorKey, setSelectorKey] = useState(0);

  return {
    fieldProps: { onPendingAreaSelectionChange: setPending, areaSelectorKey: selectorKey },
    include(areas: ActivityArea[]): ActivityArea[] {
      if (!pending) return areas;
      setPending(null);
      setSelectorKey(key => key + 1);
      return [...areas, pending];
    },
  };
}
