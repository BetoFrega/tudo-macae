"use client";

import { useMemo, useRef, useState, useSyncExternalStore } from "react";

export interface PageDraftContact {
  number: string;
  isWhatsapp: boolean;
}

/** What the person changed before asking for the page; an absent field keeps the page's current value. */
export interface PageDraft {
  description?: string | undefined;
  contacts?: PageDraftContact[] | undefined;
  /** JPEG data URL. */
  photo?: string | undefined;
}

/** The draft that went with a request, named by when the request was sent. */
export type SentDraft = PageDraft & { request: number };

/** Drafts the browser refused to store; they last until the document closes. */
const unstored = new Map<string, string>();
const listeners = new Set<() => void>();
// A change to the shape of `PageDraft` needs a new version here: stored drafts are read back unchecked.
const storageKey = (slot: string) => `tudo-macae:page-draft:v1:${slot}`;
/**
 * The preview writes in the slot named by the Business alone; each request keeps its draft in a slot of its own.
 * People who share a browser may ask for the same page: sharing a slot would publish the text of one through the request of another.
 */
const sentSlots = (businessId: string) => `${businessId}:`;
const sentSlot = (businessId: string, request: number | null) => `${sentSlots(businessId)}${request}`;

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function readSerialized(slot: string) {
  const pending = unstored.get(slot);
  if (pending !== undefined) return pending;
  try {
    return window.localStorage.getItem(storageKey(slot));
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

type PageValues = Pick<PageDraft, "description" | "contacts">;

/** What the page already says is no change, so writing something and undoing it leaves no draft. */
function withoutPageValues(draft: PageDraft, page: PageValues): PageDraft {
  const { contacts } = draft;
  const sameContacts = contacts?.length === (page.contacts ?? []).length
    && contacts.every(({ number, isWhatsapp }, index) => number === page.contacts?.[index]?.number && isWhatsapp === page.contacts[index].isWhatsapp);
  return {
    ...draft,
    description: draft.description === (page.description ?? "") ? undefined : draft.description,
    contacts: sameContacts ? undefined : contacts,
  };
}

function saveDraft(slot: string, draft: PageDraft) {
  if ([draft.description, draft.contacts, draft.photo].every(value => value === undefined)) {
    discardDraft(slot);
    return;
  }
  const serialized = JSON.stringify(draft);
  try {
    window.localStorage.setItem(storageKey(slot), serialized);
    unstored.delete(slot);
  }
  catch {
    unstored.set(slot, serialized);
  }
  listeners.forEach(listener => listener());
}

function discardDraft(slot: string) {
  unstored.delete(slot);
  try {
    window.localStorage.removeItem(storageKey(slot));
  }
  catch { /* A browser that refuses storage holds no draft. */ }
  listeners.forEach(listener => listener());
}

/** Leaves both slots as they are when there is nothing to move or the destination already holds a draft. */
function moveDraft(from: string, to: string) {
  const draft = parseDraft(readSerialized(from));
  if (!draft || readSerialized(to) !== null) return;
  // Both copies at once could exceed what the browser stores.
  discardDraft(from);
  saveDraft(to, draft);
}

/** Called when a request is sent from this browser: its draft leaves the preview, which starts over for whoever writes next. */
export function keepSentDraft(businessId: string, request: number) {
  moveDraft(businessId, sentSlot(businessId, request));
}

/** Gives the draft of a refused request back to the preview, so it can go with the next one. */
export function returnRefusedDraft(businessId: string, request: number) {
  moveDraft(sentSlot(businessId, request), businessId);
}

export function readSentDraft(businessId: string, request: number): SentDraft | null {
  const draft = parseDraft(readSerialized(sentSlot(businessId, request)));
  return draft && { ...draft, request };
}

export function saveSentDraft(businessId: string, { request, ...draft }: SentDraft) {
  saveDraft(sentSlot(businessId, request), draft);
}

export function discardSentDraft(businessId: string, request: number) {
  discardDraft(sentSlot(businessId, request));
}

function keepsSentDraft(businessId: string) {
  const prefix = sentSlots(businessId);
  if ([...unstored.keys()].some(slot => slot.startsWith(prefix))) return true;
  try {
    return Object.keys(window.localStorage).some(key => key.startsWith(storageKey(prefix)));
  }
  catch {
    return false;
  }
}

/** Whether this browser keeps the draft of any request for the Business. */
export function useKeepsSentDraft(businessId: string) {
  return useSyncExternalStore(subscribe, () => keepsSentDraft(businessId), () => false);
}

/** Whether the browser stored the draft of this request past the current document. */
export function useStoredSentDraft(businessId: string, request: number | null) {
  const slot = sentSlot(businessId, request);
  return useSyncExternalStore(subscribe, () => !unstored.has(slot) && readSerialized(slot) !== null, () => false);
}

/** The draft the preview writes, which lives only in this browser. `stored` is false while the browser refuses to keep it past this document. */
export function usePageDraft(businessId: string, page: PageValues) {
  const serialized = useSyncExternalStore(subscribe, () => readSerialized(businessId), () => null);
  const stored = useSyncExternalStore(subscribe, () => !unstored.has(businessId), () => true);
  const draft = useMemo(() => parseDraft(serialized), [serialized]);
  const photoChoice = useRef(0);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState<string>();
  // Reads the latest draft: a photo finishes processing after later typing.
  const change = (fields: PageDraft) => {
    saveDraft(businessId, withoutPageValues({ ...parseDraft(readSerialized(businessId)), ...fields }, page));
  };
  // Every choice, removal or erasure starts a new turn, so neither a photo still in preparation nor an earlier error survives it.
  function startPhotoChoice() {
    photoChoice.current += 1;
    setPreparingPhoto(false);
    setPhotoError(undefined);
  }
  return {
    draft,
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
        if (choice === photoChoice.current) change({ photo });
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
      change({ photo: undefined });
    },
    discard() {
      startPhotoChoice();
      discardDraft(businessId);
    },
  };
}
