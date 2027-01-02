"use client";

import type { PageDraft } from "./pageDraft";

/** Drafts the browser refused to store. Each lasts until the document closes or another tab changes what was stored when it was refused, even if that comes back. */
const unstored = new Map<string, { serialized: string; over: string | null }>();
const listeners = new Set<() => void>();
// A change to the shape of `PageDraft` needs a new version here: stored drafts are read back unchecked.
export const storageKey = (slot: string) => `tudo-macae:page-draft:v1:${slot}`;
export function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** Reading compares only with what is stored now; a value that another tab changed and then restored is known only by this event. */
function forgetReplaced({ key, newValue }: StorageEvent) {
  for (const [slot, { over }] of unstored) {
    // A write from before the refusal can be announced after it.
    if (key === null || (key === storageKey(slot) && newValue !== over)) unstored.delete(slot);
  }
  listeners.forEach(listener => listener());
}

function readStored(slot: string) {
  try {
    return window.localStorage.getItem(storageKey(slot));
  }
  catch {
    return null;
  }
}

export function readUnstored(slot: string) {
  const pending = unstored.get(slot);
  // A draft with a photo is a long text, read again only when there is a copy to compare.
  return pending && pending.over === readStored(slot) ? pending.serialized : undefined;
}

export function readSerialized(slot: string) {
  return readUnstored(slot) ?? readStored(slot);
}

/** Unreadable or expired text counts as no draft; the error stays here because its message quotes what the person wrote. */
export function parseDraft<Draft extends PageDraft>(serialized: string | null): Draft | null {
  if (serialized === null) return null;
  try {
    const draft = JSON.parse(serialized) as Draft;
    return draft.expiresAt !== undefined && draft.expiresAt <= Date.now() ? null : draft;
  }
  catch {
    return null;
  }
}

/** False when the browser refused to store it. */
export function store(slot: string, serialized: string) {
  try {
    window.localStorage.setItem(storageKey(slot), serialized);
    unstored.delete(slot);
    return true;
  }
  catch {
    return false;
  }
}

/** False when the draft lasts only until the document closes. */
export function saveDraft(slot: string, draft: PageDraft) {
  const { photoChoice: _, ...answers } = draft;
  if (Object.values(answers).every(value => value === undefined)) {
    discardPageDraft(slot);
    return true;
  }
  const serialized = JSON.stringify(draft);
  const stored = store(slot, serialized);
  if (!stored) {
    unstored.set(slot, { serialized, over: readStored(slot) });
    window.addEventListener("storage", forgetReplaced);
  }
  listeners.forEach(listener => listener());
  return stored;
}

export function discardPageDraft(slot: string) {
  unstored.delete(slot);
  try {
    window.localStorage.removeItem(storageKey(slot));
  }
  catch { /* A browser that refuses storage holds no draft. */ }
  listeners.forEach(listener => listener());
}

/** Makes this document read the drafts again. */
export function announceDrafts() {
  listeners.forEach(listener => listener());
}

/** The slots whose draft lasts only until the document closes. */
export const unstoredSlots = () => [...unstored.keys()];
