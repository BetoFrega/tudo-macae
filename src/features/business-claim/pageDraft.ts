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
  /** Epoch in milliseconds; past it the draft is erased. Absent keeps the draft until the person discards it. */
  expiresAt?: number;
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

/** Unreadable or expired text counts as no draft; the error stays here because its message quotes what the person wrote. */
function parseDraft<Draft extends PageDraft>(serialized: string | null): Draft | null {
  if (serialized === null) return null;
  try {
    const draft = JSON.parse(serialized) as Draft;
    return draft.expiresAt !== undefined && draft.expiresAt <= Date.now() ? null : draft;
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
export function usePageDraft<Draft extends PageDraft = PageDraft>(businessId: string) {
  const serialized = useSyncExternalStore(subscribe, () => readSerialized(businessId), () => null);
  const stored = useSyncExternalStore(subscribe, () => !unstored.has(businessId), () => true);
  const draft = useMemo(() => parseDraft<Draft>(serialized), [serialized]);
  const photoChoice = useRef(0);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState<string>();
  // Reads the latest draft: a photo finishes processing after later typing.
  const change = (fields: Partial<Draft>) => savePageDraft(businessId, { ...parseDraft(readSerialized(businessId)), ...fields });
  // Every choice, removal or erasure starts a new turn, so neither a photo still in preparation nor an earlier error survives it.
  function startPhotoChoice() {
    photoChoice.current += 1;
    setPreparingPhoto(false);
    setPhotoError(undefined);
  }
  return {
    draft,
    /** Something is kept but no longer counts as a draft. */
    expired: serialized !== null && draft === null,
    stored,
    preparingPhoto,
    photoError,
    change,
    async choosePhoto(prepared: Promise<string>) {
      startPhotoChoice();
      const choice = photoChoice.current;
      setPreparingPhoto(true);
      try {
        const photo = await prepared;
        if (choice === photoChoice.current) change({ photo } as Partial<Draft>);
      }
      catch (failure) {
        console.error("Page draft photo processing failed", { reason: failure instanceof Error ? failure.name : "unknown" });
        if (choice === photoChoice.current) setPhotoError("Não conseguimos abrir esta foto. Tente outra, em JPEG ou PNG.");
      }
      finally {
        if (choice === photoChoice.current) setPreparingPhoto(false);
      }
    },
    refusePhoto(reason: string) {
      startPhotoChoice();
      setPhotoError(reason);
    },
    removePhoto() {
      startPhotoChoice();
      change({ photo: undefined } as Partial<Draft>);
    },
    discard() {
      startPhotoChoice();
      discardPageDraft(businessId);
    },
  };
}
