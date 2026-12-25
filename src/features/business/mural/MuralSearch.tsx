"use client";

import { businessMuralSearchedEvent } from "@tudomacae/advertiser-identity/businessAnalytics";
import { normalizeSiteSearchQuery, siteSearchQueryMaxLength } from "@tudomacae/site-search/search";
import { Button } from "@tudomacae/react-primitives/button";
import { Input } from "@tudomacae/react-primitives/input";
import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import posthog from "@/integrations/analytics/posthog";
import { useEffect, useEffectEvent, useRef, type FormEvent } from "react";
import { muralHref } from "./muralSelection";

export const muralSearchFieldId = "mural-search";
const typingPauseMs = 600;
const currentAddress = () => window.location.pathname + window.location.search;

const searchField = () => document.querySelector<HTMLInputElement>(`#${muralSearchFieldId}`);

/** What the field asks for while the page still shows another search. */
export function unansweredSearch(shown = ""): string | undefined {
  const field = searchField();
  if (!field) return undefined;
  const typed = normalizeSiteSearchQuery(field.value) ?? "";
  return typed === shown ? undefined : typed;
}

/** Searches without the typing pause. Some phones keep the focus in the field when a link is tapped. */
export function requestTypedSearch() {
  searchField()?.form?.requestSubmit();
}

interface MuralSearchProps {
  labelledBy: string;
  search: string;
  /** Category the search stays in. */
  categoryId?: string;
}

/**
 * Searches the mural when the person stops typing. Everything typed until the field
 * loses focus or the form is sent is one search and one step of browser history.
 * Without JavaScript it is a plain GET form.
 */
export function MuralSearch({ labelledBy, search, categoryId }: MuralSearchProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const pause = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** The search and the address before this typing began, and the last search requested since. */
  const typing = useRef<{ before: string; address: string; requested: string } | null>(null);
  /** The last search requested, until its answer arrives; it outlives the typing that asked for it. */
  const awaited = useRef<string>(undefined);
  const drawn = useRef(false);

  const onAnswer = useEffectEvent(() => {
    // The field is in the first HTML, so a person can type before this code runs.
    if (!drawn.current) {
      drawn.current = true;
      if (unansweredSearch(search) !== undefined) onChange();
      return;
    }
    const answered = awaited.current === search;
    if (answered) awaited.current = undefined;
    if (typing.current?.requested === search) {
      // A type opened during the typing is the address this search starts from.
      if (typing.current.before === search) typing.current.address = hrefOf(search);
      return;
    }
    if (answered && typing.current) {
      typing.current = { before: search, address: hrefOf(search), requested: search };
      return;
    }
    clearTimeout(pause.current);
    typing.current = null;
    if (inputRef.current) inputRef.current.value = search;
  });

  // Back, a filter or a nearby type changes the search from outside the field; the answer to what was typed does not.
  useEffect(() => {
    onAnswer();
  }, [search, categoryId]);

  useEffect(() => {
    const stopTyping = () => {
      clearTimeout(pause.current);
      typing.current = null;
    };
    window.addEventListener("popstate", stopTyping);
    return () => {
      window.removeEventListener("popstate", stopTyping);
      clearTimeout(pause.current);
    };
  }, []);

  const hrefOf = (value: string) => muralHref({ ...(value ? { search: value } : {}), ...(categoryId ? { categoryId } : {}) });

  /** The first result adds one step. While it is loading the address is still the old one, which must stay in history. */
  function show(value: string, { before, address }: { before: string; address: string }) {
    const added = currentAddress() !== address;
    if (value === before) {
      if (added) router.back();
      else router.replace(address, { scroll: false });
      return;
    }
    router[added ? "replace" : "push"](hrefOf(value), { scroll: false });
  }

  function request() {
    clearTimeout(pause.current);
    const current = typing.current;
    const value = normalizeSiteSearchQuery(inputRef.current?.value) ?? "";
    if (!current || value === current.requested) return;
    if (current.requested === current.before) {
      const event = businessMuralSearchedEvent();
      posthog.capture(event.name, event.properties);
    }
    current.requested = value;
    awaited.current = value;
    show(value, current);
  }

  function onChange() {
    typing.current ??= { before: search, address: currentAddress(), requested: search };
    clearTimeout(pause.current);
    pause.current = setTimeout(request, typingPauseMs);
  }

  function finish() {
    request();
    typing.current = null;
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    finish();
    // The phone keyboard would cover the results.
    if (window.matchMedia("(pointer: coarse)").matches) inputRef.current?.blur();
  }

  return (
    <form
      role="search"
      action="/"
      method="get"
      aria-label="Buscar no mural"
      className="ph-no-capture mt-4 flex max-w-2xl gap-2"
      onSubmit={onSubmit}
    >
      {categoryId && <input type="hidden" name="categoria" value={categoryId} />}
      <Input
        ref={inputRef}
        id={muralSearchFieldId}
        name="busca"
        type="search"
        aria-labelledby={labelledBy}
        defaultValue={search}
        maxLength={siteSearchQueryMaxLength}
        placeholder="Ex.: dentista, bolo, eletricista"
        autoComplete="off"
        enterKeyHint="search"
        className="ph-no-capture min-h-11 min-w-0 flex-1"
        onChange={onChange}
        onBlur={finish}
      />
      <Button type="submit" className="min-h-11 min-w-11">
        <Search aria-hidden="true" className="size-4" />
        <span className="max-sm:sr-only">Buscar</span>
      </Button>
    </form>
  );
}
