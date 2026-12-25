"use client";

import { useMemo, useRef, useState, useSyncExternalStore } from "react";

export interface PageDraftContact {
  number: string;
  isWhatsapp: boolean;
}

/** What the person changed before asking for the page; an absent field keeps the page's current value. */
export interface PageDraft {
  /** Tells this draft from one started after it was erased. Absent in a draft that only its page identifies. */
  id?: string;
  description?: string | undefined;
  contacts?: PageDraftContact[] | undefined;
  /** JPEG data URL. */
  photo?: string | undefined;
  /** Changes with every choice or removal of the photo, in any tab, so a photo prepared for an earlier one is dropped. */
  photoChoice?: string;
  /** Epoch in milliseconds; past it the draft is erased. Absent keeps the draft until the person discards it. */
  expiresAt?: number;
}

/** Drafts the browser refused to store. Each lasts until the document closes or another tab changes what was stored when it was refused, even if that comes back. */
const unstored = new Map<string, { serialized: string; over: string | null }>();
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

/** Reading compares only with what is stored now; a value that another tab changed and then restored is known only by this event. */
function forgetReplaced({ key, newValue }: StorageEvent) {
  for (const [businessId, { over }] of unstored) {
    // A write from before the refusal can be announced after it.
    if (key === null || (key === storageKey(businessId) && newValue !== over)) unstored.delete(businessId);
  }
  listeners.forEach(listener => listener());
}

function readStored(businessId: string) {
  try {
    return window.localStorage.getItem(storageKey(businessId));
  }
  catch {
    return null;
  }
}

function readUnstored(businessId: string) {
  const pending = unstored.get(businessId);
  // A draft with a photo is a long text, read again only when there is a copy to compare.
  return pending && pending.over === readStored(businessId) ? pending.serialized : undefined;
}

function readSerialized(businessId: string) {
  return readUnstored(businessId) ?? readStored(businessId);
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
  const { photoChoice: _, ...answers } = draft;
  if (Object.values(answers).every(value => value === undefined)) {
    discardPageDraft(businessId);
    return;
  }
  const serialized = JSON.stringify(draft);
  try {
    window.localStorage.setItem(storageKey(businessId), serialized);
    unstored.delete(businessId);
  }
  catch {
    unstored.set(businessId, { serialized, over: readStored(businessId) });
    window.addEventListener("storage", forgetReplaced);
  }
  listeners.forEach(listener => listener());
}

export function discardPageDraft(businessId: string) {
  unstored.delete(businessId);
  try {
    window.localStorage.removeItem(storageKey(businessId));
  }
  catch { /* A browser that refuses storage holds no draft. */ }
  listeners.forEach(listener => listener());
}

export function readPageDraft<Draft extends PageDraft>(businessId: string) {
  return parseDraft<Draft>(readSerialized(businessId));
}

/** `stamp` adds to every save. */
export function changePageDraft<Draft extends PageDraft>(businessId: string, fields: Partial<Draft>, stamp?: (current: Draft | null) => Partial<Draft>) {
  const current = readPageDraft<Draft>(businessId);
  savePageDraft(businessId, { ...current, ...fields, ...stamp?.(current) });
}

/** Drafts last while the document is open, so a tab left open calls this again as time passes. */
export function erasePageDraftIfExpired(businessId: string) {
  const serialized = readSerialized(businessId);
  if (serialized !== null && parseDraft(serialized) === null) discardPageDraft(businessId);
}

/** The draft lives only in this browser. `stored` is false while the browser refuses to keep it past this document. */
export function usePageDraft<Draft extends PageDraft = PageDraft>(businessId: string, stamp?: (current: Draft | null) => Partial<Draft>) {
  const serialized = useSyncExternalStore(subscribe, () => readSerialized(businessId), () => null);
  const stored = useSyncExternalStore(subscribe, () => readUnstored(businessId) === undefined, () => true);
  const draft = useMemo(() => parseDraft<Draft>(serialized), [serialized]);
  const photoChoice = useRef(0);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState<string>();
  /** What the browser keeps now, which another tab may have changed after this render. */
  const latest = () => readPageDraft<Draft>(businessId);
  const change = (fields: Partial<Draft>) => changePageDraft(businessId, fields, stamp);
  // Every choice, removal or erasure starts a new turn, so neither a photo still in preparation nor an earlier error survives it.
  function startPhotoChoice() {
    photoChoice.current += 1;
    setPreparingPhoto(false);
    setPhotoError(undefined);
  }
  /** Shows what `latest` reads, for a change this tab was not told about yet. */
  const refresh = () => listeners.forEach(listener => listener());
  return {
    draft,
    latest,
    refresh,
    stored,
    preparingPhoto,
    photoError,
    change,
    async choosePhoto(prepared: Promise<string>) {
      startPhotoChoice();
      const choice = photoChoice.current;
      setPreparingPhoto(true);
      if (latest()) change({ photoChoice: crypto.randomUUID() } as Partial<Draft>);
      const before = latest();
      // Another tab may erase the draft, or choose or remove its photo, while this one is prepared.
      const current = () => {
        const now = latest();
        return choice === photoChoice.current && (before === null || now?.id === before.id) && now?.photoChoice === before?.photoChoice;
      };
      try {
        const photo = await prepared;
        if (current()) change({ photo } as Partial<Draft>);
      }
      catch (failure) {
        console.error("Page draft photo processing failed", { reason: failure instanceof Error ? failure.name : "unknown" });
        if (current()) setPhotoError("Não conseguimos abrir esta foto. Tente outra, em JPEG ou PNG.");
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
      change({ photo: undefined, photoChoice: crypto.randomUUID() } as Partial<Draft>);
    },
    /** Erases the draft on screen. One that another tab started in its place stays, and is shown. */
    discard() {
      startPhotoChoice();
      const kept = latest();
      if (draft && kept && kept.id !== draft.id) refresh();
      else discardPageDraft(businessId);
    },
  };
}
