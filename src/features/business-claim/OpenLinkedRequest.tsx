"use client";

import { useEffect } from "react";

/** Brings the request named by the fragment into view. The queue streams in after the browser already looked for it, and again after signing in on the same address. */
export function OpenLinkedRequest() {
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id) document.getElementById(decodeURIComponent(id))?.scrollIntoView();
  }, []);
  return null;
}
