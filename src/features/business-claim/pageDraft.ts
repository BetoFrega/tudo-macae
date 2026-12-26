"use client";

import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { announceDrafts, discardPageDraft, parseDraft, readSerialized, readUnstored, saveDraft, storageKey, store, subscribe, unstoredSlots } from "./draftStorage";

export { discardPageDraft } from "./draftStorage";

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

/** The draft that went with a request, named by the submission that opened it. */
export type SentDraft = PageDraft & { request: string };

/**
 * The preview writes in the slot named by the Business alone; each request keeps its draft in a slot of its own.
 * People who share a browser may ask for the same page: sharing a slot would publish the text of one through the request of another.
 */
const sentSlots = (businessId: string) => `${businessId}:`;
const sentSlot = (businessId: string, request: string) => `${sentSlots(businessId)}${request}`;

/** Names the request that emptied the preview, while nobody used the preview since. */
const emptiedByKey = (businessId: string) => `tudo-macae:page-draft-emptied-by:v1:${businessId}`;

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
    announceDrafts();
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
  discardPageDraft(businessId);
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
  if (readSerialized(businessId) === sent) discardPageDraft(slot);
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
  discardPageDraft(sentSlot(businessId, request));
  if (emptiedPreview(businessId, request)) forgetWhoEmptied(businessId);
}

function keepsSentDraft(businessId: string) {
  const prefix = sentSlots(businessId);
  if (unstoredSlots().some(slot => slot.startsWith(prefix))) return true;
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
  return useSyncExternalStore(subscribe, () => readUnstored(slot) === undefined && readSerialized(slot) !== null, () => false);
}

export function readPageDraft<Draft extends PageDraft>(businessId: string) {
  return parseDraft<Draft>(readSerialized(businessId));
}

interface DraftRules<Draft> {
  /** The page being changed, whose values are not kept as changes. */
  page?: PageValues;
  /** Adds to every save. */
  stamp?: (current: Draft | null) => Partial<Draft>;
}

export function changePageDraft<Draft extends PageDraft>(businessId: string, fields: Partial<Draft>, { page, stamp }: DraftRules<Draft> = {}) {
  forgetWhoEmptied(businessId);
  const current = readPageDraft<Draft>(businessId);
  const next = { ...current, ...fields, ...stamp?.(current) };
  saveDraft(businessId, page ? withoutPageValues(next, page) : next);
}

/** Drafts last while the document is open, so a tab left open calls this again as time passes. */
export function erasePageDraftIfExpired(businessId: string) {
  const serialized = readSerialized(businessId);
  if (serialized !== null && parseDraft(serialized) === null) discardPageDraft(businessId);
}

/** The draft the preview writes, which lives only in this browser. `stored` is false while the browser refuses to keep it past this document. */
export function usePageDraft<Draft extends PageDraft = PageDraft>(businessId: string, rules?: DraftRules<Draft>) {
  const serialized = useSyncExternalStore(subscribe, () => readSerialized(businessId), () => null);
  const stored = useSyncExternalStore(subscribe, () => readUnstored(businessId) === undefined, () => true);
  const draft = useMemo(() => parseDraft<Draft>(serialized), [serialized]);
  const photoChoice = useRef(0);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState<string>();
  /** What the browser keeps now, which another tab may have changed after this render. */
  const latest = () => readPageDraft<Draft>(businessId);
  const change = (fields: Partial<Draft>) => changePageDraft(businessId, fields, rules);
  // Every choice, removal or erasure starts a new turn, so neither a photo still in preparation nor an earlier error survives it.
  function startPhotoChoice() {
    photoChoice.current += 1;
    setPreparingPhoto(false);
    setPhotoError(undefined);
  }
  /** Shows what `latest` reads, for a change this tab was not told about yet. */
  const refresh = announceDrafts;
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
      if (draft && kept && kept.id !== draft.id) return refresh();
      forgetWhoEmptied(businessId);
      discardPageDraft(businessId);
    },
  };
}
