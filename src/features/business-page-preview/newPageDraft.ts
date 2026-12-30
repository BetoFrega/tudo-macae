"use client";

import { useEffect } from "react";
import type { DraftProgress } from "./previewStep";
import { changePageDraft, discardPageDraft, erasePageDraftIfExpired, readPageDraft, usePageDraft, type PageDraft } from "@/features/business-claim/pageDraft";

/** The answers about a page that does not exist yet. */
export interface NewPageDraft extends PageDraft, DraftProgress {
  title?: string;
  /** The page exists; the draft stays only until its photo arrives or the person gives up on it. An earlier attempt, whose answer was lost, may have created it with other answers. */
  published?: { profileId: string; revision: number; uploadId: string; withEarlierAnswers?: boolean; typeNotRequested?: string };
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
/**
 * A name typed outside the preview for what may be another business waits here until the person decides which page to go on with.
 * Apart from the draft, it neither goes away with it, in any tab, nor has its 30 days renewed by what is saved there.
 */
const waitingKey = "novo-em-espera";
type WaitingPage = PageDraft & { title: string };
const lifetimeMs = 30 * 24 * 60 * 60 * 1000;
const expiryCheckMs = 60 * 1000;

/** Every answer starts the 30 days again. The id, born with the first answer, is the publication's: two tabs with the same draft publish one page. */
function stampOf(current: NewPageDraft | null) {
  return { id: current?.id ?? crypto.randomUUID(), expiresAt: Date.now() + lifetimeMs };
}

const sameName = (one: string, other: string) => one.trim().toLocaleLowerCase("pt-BR") === other.trim().toLocaleLowerCase("pt-BR");

/** The browser keeps nothing about the business but its name. */
function onlyNamed(kept: NewPageDraft | null) {
  const { description, phone, photo } = answersOf(kept);
  return !kept?.published && !description && !phone && !photo;
}

/** Takes a name typed outside the preview. It must not put on another business what this browser keeps about the first one. */
export function nameNewPage(typed: string) {
  const kept = readPageDraft<NewPageDraft>(draftKey);
  const same = sameName(kept?.title ?? "", typed);
  if (!same && !onlyNamed(kept)) return changePageDraft<WaitingPage>(waitingKey, { title: typed, expiresAt: Date.now() + lifetimeMs });
  if (same && onlyNamed(kept)) changePageDraft<NewPageDraft>(draftKey, { title: typed }, { stamp: stampOf });
  // Another business gets its own id and starts over: a step or a publication already opened for the first one must not take it.
  if (!same) changePageDraft<NewPageDraft>(draftKey, { title: typed, reached: undefined, ready: undefined }, { stamp: () => stampOf(null) });
  discardPageDraft(waitingKey);
}

/** With no draft left, the name that was waiting starts the page. */
function startWaitingPage() {
  const waiting = readPageDraft<WaitingPage>(waitingKey);
  if (!waiting || readPageDraft(draftKey)) return;
  changePageDraft<NewPageDraft>(draftKey, { ...waiting, id: crypto.randomUUID() });
  discardPageDraft(waitingKey);
}

function eraseIfExpired() {
  erasePageDraftIfExpired(draftKey);
  erasePageDraftIfExpired(waitingKey);
}

export function useNewPageDraft() {
  const store = usePageDraft<NewPageDraft>(draftKey, { stamp: stampOf });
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
  return { ...store, answer: answersOf(store.draft) };
}

const same = (one: PageDraft | null, other: PageDraft | null) => JSON.stringify(one) === JSON.stringify(other);

/** The choice between the kept draft and the page whose name waits; `otherTitle` is absent when there is nothing to choose. */
export function useWaitingPage(store: ReturnType<typeof useNewPageDraft>) {
  const waiting = usePageDraft<WaitingPage>(waitingKey);
  useEffect(() => {
    if (!store.draft && waiting.draft) startWaitingPage();
  }, [store.draft, waiting.draft]);
  /** The person decided about both pages as they were shown. If another tab changed anything in them, such as publishing the kept one, they decide again. */
  function decide(decision: (waiting: WaitingPage) => void) {
    const [kept, other] = [store.latest(), waiting.latest()];
    if (kept && other && same(kept, store.draft) && same(other, waiting.draft)) decision(other);
    else store.refresh();
  }
  return {
    otherTitle: store.draft ? waiting.draft?.title : undefined,
    goOnWithKeptPage: () => decide(() => waiting.discard()),
    renameKeptPage: () => decide(({ title }) => {
      store.change({ title });
      waiting.discard();
    }),
    startOtherPage: () => decide(() => {
      store.discard();
      startWaitingPage();
    }),
  };
}
