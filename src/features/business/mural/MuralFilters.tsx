"use client";

import { businessMuralFilteredEvent } from "@tudomacae/advertiser-identity/businessAnalytics";
import type { MuralSelection } from "@tudomacae/advertiser-identity/businessMural";
import Link from "next/link";
import { useRouter } from "next/navigation";
import posthog from "posthog-js";
import { useEffect, useEffectEvent, useRef } from "react";
import { requestTypedSearch, unansweredSearch } from "./MuralSearch";
import { muralHref } from "./muralSelection";

interface MuralFiltersProps {
  categories: { id: string; name: string }[];
  selection: MuralSelection;
}

/**
 * One line of business types; on phones it scrolls sideways and shows the chosen one.
 * Links carry the search, so `ph-no-capture` keeps their addresses out of autocapture and replay.
 */
export function MuralFilters({ categories, selection: { search, categoryId, subcategoryId } }: MuralFiltersProps) {
  const router = useRouter();
  const listRef = useRef<HTMLUListElement>(null);
  const hrefOf = (id: string | undefined) => muralHref({ ...(search ? { search } : {}), ...(id ? { categoryId: id } : {}) });
  /** The type chosen while a search was loading. */
  const waiting = useRef<{ search: string; categoryId: string | undefined } | null>(null);

  const chooseWaiting = useEffectEvent(() => {
    const chosen = waiting.current;
    waiting.current = null;
    if (chosen?.search !== (search ?? "")) return;
    // A search that leaves a nearby type also leaves its category, so only the answer tells if the choice is already open.
    if (chosen.categoryId === categoryId && !subcategoryId) return;
    router.push(hrefOf(chosen.categoryId), { scroll: false });
  });

  // The type opens only after its search is in history, so Back undoes one at a time.
  useEffect(() => {
    chooseWaiting();
  }, [search, categoryId, subcategoryId]);

  useEffect(() => {
    const list = listRef.current;
    const chosen = list?.querySelector<HTMLElement>("[aria-current]");
    if (list && chosen) list.scrollLeft = chosen.offsetLeft - (list.clientWidth - chosen.offsetWidth) / 2;
  }, [categoryId]);

  return (
    <nav aria-label="Tipos de negócio" className="ph-no-capture">
      <ul
        ref={listRef}
        className="
          relative -mx-4 flex gap-2 overflow-x-auto px-4 py-2
          sm:mx-0 sm:px-1
        "
      >
        {[{ id: undefined, name: "Todos" }, ...categories].map(({ id, name }) => (
          <li key={id ?? "all"} className="shrink-0">
            <Link
              href={hrefOf(id)}
              scroll={false}
              prefetch={false}
              aria-current={id === categoryId ? "true" : undefined}
              onNavigate={(event) => {
                const typed = unansweredSearch(search);
                waiting.current = null;
                if (typed === undefined) return;
                event.preventDefault();
                waiting.current = { search: typed, categoryId: id };
                requestTypedSearch();
              }}
              onClick={() => {
                const event = businessMuralFilteredEvent(id ? { categoryId: id } : {});
                posthog.capture(event.name, event.properties);
              }}
              className="
                inline-flex min-h-11 items-center rounded-full border
                border-primary/40 px-4 text-sm font-medium text-primary
                hover:bg-primary/5
                focus-visible:outline-2 focus-visible:outline-offset-2
                focus-visible:outline-primary
                aria-[current]:border-primary aria-[current]:bg-primary
                aria-[current]:text-primary-foreground
              "
            >
              {name}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
