"use client";

import { useEffect } from "react";
import { usePageDraft, type PageDraft } from "@/features/business-claim/pageDraft";

/** The answers about a page that does not exist yet. */
export interface NewPageDraft extends PageDraft {
  title?: string;
  /** The person already saw the page ready, so each later change leads back to it. */
  ready?: boolean;
  /** Repeating a publication that got no answer with the same id returns the page it created. */
  operationId?: string;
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

const lifetimeMs = 30 * 24 * 60 * 60 * 1000;

export function useNewPageDraft() {
  const store = usePageDraft<NewPageDraft>("novo");
  const { expired, discard } = store;
  useEffect(() => {
    if (expired) discard();
  });
  /** Every answer starts the 30 days again. */
  const change = (fields: Partial<NewPageDraft>) => store.change({ ...fields, expiresAt: Date.now() + lifetimeMs });
  return { ...store, change, answer: answersOf(store.draft) };
}
