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
  /** When the request this draft went with was sent. Another account that uses this browser must not receive the draft as its own. */
  request?: number | undefined;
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

function savePageDraft(businessId: string, draft: PageDraft) {
  if ([draft.description, draft.contacts, draft.photo].every(value => value === undefined)) {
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

/** Called when a request is sent from this browser. A draft already tied to a request stays with it. */
export function tieDraftToRequest(businessId: string, request: number) {
  const draft = parseDraft(readSerialized(businessId));
  if (draft && draft.request === undefined) savePageDraft(businessId, { ...draft, request });
}

/** The draft lives only in this browser. Without `page`, a change keeps emptied fields as written: only the page tells an emptied field from an unchanged one. `stored` is false while the browser refuses to keep it past this document. */
export function usePageDraft(businessId: string, page?: PageValues) {
  const serialized = useSyncExternalStore(subscribe, () => readSerialized(businessId), () => null);
  const stored = useSyncExternalStore(subscribe, () => !unstored.has(businessId), () => true);
  const draft = useMemo(() => parseDraft(serialized), [serialized]);
  const photoChoice = useRef(0);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState<string>();
  // Reads the latest draft: a photo finishes processing after later typing.
  const change = (fields: PageDraft) => {
    const changed = { ...parseDraft(readSerialized(businessId)), ...fields };
    savePageDraft(businessId, page ? withoutPageValues(changed, page) : changed);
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
      discardPageDraft(businessId);
    },
  };
}
