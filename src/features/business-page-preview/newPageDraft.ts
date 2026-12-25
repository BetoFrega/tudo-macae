"use client";

import { useEffect } from "react";
import { changePageDraft, erasePageDraftIfExpired, readPageDraft, usePageDraft, type PageDraft } from "@/features/business-claim/pageDraft";

/** The answers about a page that does not exist yet. */
export interface NewPageDraft extends PageDraft {
  title?: string;
  /** The person already saw the page ready, so each later change leads back to it. */
  ready?: boolean;
  /** The page exists; the draft stays only until its photo arrives or the person gives up on it. An earlier attempt, whose answer was lost, may have created it with other answers. */
  published?: { profileId: string; revision: number; uploadId: string; withEarlierAnswers?: boolean };
}

const nameMinLength = 3;

/** Below this the draft has no page to show or publish. */
export function isNamed(title = "") {
  return title.trim().length >= nameMinLength;
}

function answersOf(draft: NewPageDraft | null) {
  const { title = "", description = "", contacts = [], photo } = draft ?? {};
  return { title: title.trim(), description: description.trim(), phone: contacts[0]?.number ?? "", photo };
}

const draftKey = "novo";
const lifetimeMs = 30 * 24 * 60 * 60 * 1000;
const expiryCheckMs = 60 * 1000;

/** Every answer starts the 30 days again. The id, born with the first answer, is the publication's: two tabs with the same draft publish one page. */
function stampOf(current: NewPageDraft | null) {
  return { id: current?.id ?? crypto.randomUUID(), expiresAt: Date.now() + lifetimeMs };
}

/** Takes a name typed outside the preview. A page already published keeps its own: its draft only waits for the photo. */
export function nameNewPage(title: string) {
  if (!readPageDraft<NewPageDraft>(draftKey)?.published) changePageDraft<NewPageDraft>(draftKey, { title }, stampOf);
}

export function useNewPageDraft() {
  const store = usePageDraft<NewPageDraft>(draftKey, stampOf);
  useEffect(() => {
    const eraseIfExpired = () => erasePageDraftIfExpired(draftKey);
    eraseIfExpired();
    const check = setInterval(eraseIfExpired, expiryCheckMs);
    // A phone stops the timers of a page in the background.
    document.addEventListener("visibilitychange", eraseIfExpired);
    window.addEventListener("focus", eraseIfExpired);
    return () => {
      clearInterval(check);
      document.removeEventListener("visibilitychange", eraseIfExpired);
      window.removeEventListener("focus", eraseIfExpired);
    };
  }, []);
  return { ...store, answer: answersOf(store.draft) };
}
