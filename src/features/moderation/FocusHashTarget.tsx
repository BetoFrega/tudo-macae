"use client";

import { useEffect } from "react";

/**
 * Focuses the element that the address points to. The page streams its content, so the browser's own jump to the
 * fragment finds nothing or an element that is then replaced.
 */
export function FocusHashTarget() {
  useEffect(() => document.getElementById(window.location.hash.slice(1))?.focus(), []);
  return null;
}
