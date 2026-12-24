"use client";

import { useEffect } from "react";

/** Drops `?salvo=1` from the address, so a reload or a later refresh of the list does not announce the save again. */
export function ForgetSavedMark() {
  useEffect(() => window.history.replaceState(null, "", window.location.pathname), []);
  return null;
}
