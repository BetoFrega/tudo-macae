"use client";

import { useEffect } from "react";
import { openStep } from "./previewStep";
import { changePageDraft, erasePageDraftIfExpired, readPageDraft, usePageDraft, type PageDraft } from "@/features/business-claim/pageDraft";

/** The answers about a page that does not exist yet. */
export interface NewPageDraft extends PageDraft {
  title?: string;
  /** A name typed outside the preview for what may be another business. The person decides which page to go on with. It lasts 30 days from when it was typed, whatever is saved about this page since. */
  otherPage?: { title: string; expiresAt: number } | undefined;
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

const sameName = (one: string, other: string) => one.trim().toLocaleLowerCase("pt-BR") === other.trim().toLocaleLowerCase("pt-BR");

/** Takes a name typed outside the preview. It must not put on another business what this browser keeps about the first one. */
export function nameNewPage(typed: string) {
  const kept = readPageDraft<NewPageDraft>(draftKey);
  const { title, description, phone, photo } = answersOf(kept);
  const free = !kept?.published && !description && !phone && !photo;
  const otherPage = free || sameName(title, typed) ? undefined : { title: typed, expiresAt: Date.now() + lifetimeMs };
  const named = free ? { title: typed, otherPage } : { otherPage };
  changePageDraft<NewPageDraft>(draftKey, named, stampOf);
}

/** Starts the page whose name waited in `gone`, a draft erased before the person decided. */
export function startPageLeftWaiting({ otherPage }: NewPageDraft) {
  if (otherPage && otherPage.expiresAt > Date.now()) changePageDraft<NewPageDraft>(draftKey, { id: crypto.randomUUID(), ...otherPage });
}

function eraseIfExpired() {
  erasePageDraftIfExpired(draftKey);
  const otherPage = readPageDraft<NewPageDraft>(draftKey)?.otherPage;
  // Without the stamp: a name that goes away does not renew the draft.
  if (otherPage && otherPage.expiresAt <= Date.now()) changePageDraft<NewPageDraft>(draftKey, { otherPage: undefined });
}

export function useNewPageDraft() {
  const store = usePageDraft<NewPageDraft>(draftKey, stampOf);
  useEffect(() => {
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
  /** The person decided about the draft as it was shown. If another tab changed anything in it, such as publishing it, they decide again. */
  function decide(decision: (kept: NewPageDraft) => void) {
    const kept = store.latest();
    if (kept && JSON.stringify(kept) === JSON.stringify(store.draft)) decision(kept);
    else store.refresh();
  }
  return {
    ...store,
    answer: answersOf(store.draft),
    goOnWithKeptPage: () => decide(() => store.change({ otherPage: undefined })),
    renameKeptPage: () => decide(({ otherPage, published }) => store.change({ otherPage: undefined, ...(otherPage && !published ? { title: otherPage.title } : {}) })),
    startOtherPage: () => decide(({ otherPage }) => {
      store.discard();
      store.change({ title: otherPage?.title ?? "" });
      openStep("nome");
    }),
  };
}
