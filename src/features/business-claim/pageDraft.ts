"use client";

import { useMemo, useRef, useState, useSyncExternalStore } from "react";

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

/** Unreadable text counts as no draft; the error stays here because its message quotes what the person wrote. */
function parseDraft(serialized: string | null): PageDraft | null {
  if (serialized === null) return null;
  try {
    return JSON.parse(serialized) as PageDraft;
  }
  catch {
    return null;
  }
}

function savePageDraft(businessId: string, draft: PageDraft) {
  if (Object.values(draft).every(value => value === undefined)) {
    discardPageDraft(businessId);
    return;
  }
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
  const draft = useMemo(() => parseDraft(serialized), [serialized]);
  const photoChoice = useRef(0);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  // Reads the latest draft: a photo finishes processing after later typing.
  const change = (fields: PageDraft) => savePageDraft(businessId, { ...parseDraft(readSerialized(businessId)), ...fields });
  // Every choice, removal or erasure starts a new turn, so a photo still in preparation cannot return after it.
  function dropPreparingPhoto() {
    photoChoice.current += 1;
    setPreparingPhoto(false);
  }
  return {
    draft,
    stored,
    preparingPhoto,
    change,
    async choosePhoto(prepared: Promise<string>) {
      dropPreparingPhoto();
      const choice = photoChoice.current;
      setPreparingPhoto(true);
      try {
        const photo = await prepared;
        if (choice === photoChoice.current) change({ photo });
      }
      finally {
        if (choice === photoChoice.current) setPreparingPhoto(false);
      }
    },
    removePhoto() {
      dropPreparingPhoto();
      change({ photo: undefined });
    },
    discard() {
      dropPreparingPhoto();
      discardPageDraft(businessId);
    },
  };
}
