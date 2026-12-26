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

/** The draft that went with a request, named by the submission that opened it. */
export type SentDraft = PageDraft & { request: string };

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
const sentSlot = (businessId: string, request: string) => `${sentSlots(businessId)}${request}`;

/** Names the request that emptied the preview, while nobody used the preview since. */
const emptiedByKey = (businessId: string) => `tudo-macae:page-draft-emptied-by:v1:${businessId}`;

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

/** False when the browser refused to store it. */
function store(slot: string, serialized: string) {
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
function saveDraft(slot: string, draft: PageDraft) {
  if ([draft.description, draft.contacts, draft.photo].every(value => value === undefined)) {
    discardDraft(slot);
    return true;
  }
  const serialized = JSON.stringify(draft);
  const stored = store(slot, serialized);
  if (!stored) unstored.set(slot, serialized);
  listeners.forEach(listener => listener());
  return stored;
}

function discardDraft(slot: string) {
  unstored.delete(slot);
  try {
    window.localStorage.removeItem(storageKey(slot));
  }
  catch { /* A browser that refuses storage holds no draft. */ }
  listeners.forEach(listener => listener());
}

/** Submissions this document already sent, whose request may be open even without an answer. */
const attempted = new Set<string>();

/**
 * Called before a request is sent: copies the draft of the preview for it, so an answer that never arrives does not separate them.
 * A repeated submission keeps the copy of the first one. Without room for the copy, the draft stays only in the preview.
 */
export function copyDraftToSend(businessId: string, request: string) {
  const repeated = attempted.has(request);
  const serialized = readSerialized(businessId);
  attempted.add(request);
  if (!repeated && serialized !== null) {
    store(sentSlot(businessId, request), serialized);
    listeners.forEach(listener => listener());
  }
  return {
    repeated,
    discard() {
      attempted.delete(request);
      discardSentDraft(businessId, request);
    },
  };
}

/**
 * Once the request is open, its draft leaves the preview, which starts over for whoever writes next. What was written there since stays.
 * Even without a draft, it ends the right of an earlier request to fill the preview again.
 */
export function clearSentPreview(businessId: string, request: string) {
  if (!emptiedPreview(businessId, request)) forgetWhoEmptied(businessId);
  const sent = readSerialized(sentSlot(businessId, request));
  if (sent === null || sent !== readSerialized(businessId)) return;
  discardDraft(businessId);
  try {
    window.localStorage.setItem(emptiedByKey(businessId), request);
  }
  catch { /* Without the name, a refusal leaves the draft with its request. */ }
}

function emptiedPreview(businessId: string, request: string) {
  try {
    return window.localStorage.getItem(emptiedByKey(businessId)) === request;
  }
  catch {
    return false;
  }
}

function forgetWhoEmptied(businessId: string) {
  try {
    window.localStorage.removeItem(emptiedByKey(businessId));
  }
  catch { /* A browser that refuses storage names no request. */ }
}

/**
 * Gives the draft of a refused request back to the preview, so it can go with the next one, unless the preview was used since.
 * Whoever used it, even to write and erase, may be another person, who could send this text as their own.
 */
export function returnRefusedDraft(businessId: string, request: string) {
  const slot = sentSlot(businessId, request);
  const sent = readSerialized(slot);
  if (sent === null) return;
  if (readSerialized(businessId) === null && !(emptiedPreview(businessId, request) && store(businessId, sent))) return;
  if (readSerialized(businessId) === sent) discardDraft(slot);
}

export function readSentDraft(businessId: string, request: string): SentDraft | null {
  const draft = parseDraft(readSerialized(sentSlot(businessId, request)));
  return draft && { ...draft, request };
}

/** False when the draft lasts only until the document closes. */
export function saveSentDraft(businessId: string, { request, ...draft }: SentDraft) {
  return saveDraft(sentSlot(businessId, request), draft);
}

export function discardSentDraft(businessId: string, request: string) {
  discardDraft(sentSlot(businessId, request));
  if (emptiedPreview(businessId, request)) forgetWhoEmptied(businessId);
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
export function useStoredSentDraft(businessId: string, request: string) {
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
    forgetWhoEmptied(businessId);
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
      forgetWhoEmptied(businessId);
      discardDraft(businessId);
    },
  };
}
