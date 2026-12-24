"use client";

import { useMemo, useSyncExternalStore } from "react";

export interface PageDraftContact {
  number: string;
  isWhatsapp: boolean;
}

/** What the person changed before asking for the page; an absent field keeps the page's current value. */
export interface PageDraft {
  description?: string;
  contacts?: PageDraftContact[];
  /** JPEG data URL. */
  photo?: string | undefined;
}

/** Drafts the browser refused to store; they last until the document closes. */
const unstored = new Map<string, string>();
const listeners = new Set<() => void>();
// A change to the shape of `PageDraft` needs a new version here: stored drafts are read back unchecked.
const storageKey = (businessId: string) => `tudo-macae:page-draft:v1:${businessId}`;

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function readSerialized(businessId: string) {
  const pending = unstored.get(businessId);
  if (pending !== undefined) return pending;
  try {
    return window.localStorage.getItem(storageKey(businessId));
  }
  catch {
    return null;
  }
}

function savePageDraft(businessId: string, draft: PageDraft) {
  const serialized = JSON.stringify(draft);
  try {
    window.localStorage.setItem(storageKey(businessId), serialized);
    unstored.delete(businessId);
  }
  catch {
    unstored.set(businessId, serialized);
  }
  listeners.forEach(listener => listener());
}

function discardPageDraft(businessId: string) {
  unstored.delete(businessId);
  try {
    window.localStorage.removeItem(storageKey(businessId));
  }
  catch { /* A browser that refuses storage holds no draft. */ }
  listeners.forEach(listener => listener());
}

/** The draft lives only in this browser. `stored` is false while the browser refuses to keep it past this document. */
export function usePageDraft(businessId: string) {
  const serialized = useSyncExternalStore(subscribe, () => readSerialized(businessId), () => null);
  const stored = useSyncExternalStore(subscribe, () => !unstored.has(businessId), () => true);
  const draft = useMemo(() => serialized === null ? null : JSON.parse(serialized) as PageDraft, [serialized]);
  return {
    draft,
    stored,
    // Reads the latest draft: a photo finishes processing after later typing.
    change: (fields: PageDraft) => savePageDraft(businessId, { ...JSON.parse(readSerialized(businessId) ?? "{}") as PageDraft, ...fields }),
    discard: () => discardPageDraft(businessId),
  };
}
