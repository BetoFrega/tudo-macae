"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { unansweredSearch } from "./MuralSearch";

/** Adds plates in place. The size stays in the address, so returning from a Business shows them again. It carries the search, hence `ph-no-capture`. */
export function MuralMore({ href, shown, search }: { href: string | undefined; shown: number; search: string | undefined }) {
  const shownBefore = useRef<number>(undefined);

  // The first new plate takes the button's place in the reading order.
  useEffect(() => {
    const position = shownBefore.current;
    if (position === undefined || position >= shown) return;
    shownBefore.current = undefined;
    document.querySelector<HTMLElement>(`[data-mural-plate="${position}"] a`)?.focus({ preventScroll: true });
  }, [shown]);

  if (!href) return null;
  return (
    <Link
      href={href}
      replace
      scroll={false}
      prefetch={false}
      // Not called when the link opens in another tab.
      onNavigate={(event) => {
        // Leaving the field already asked for a search, which this older link would discard.
        if (unansweredSearch(search) !== undefined) {
          event.preventDefault();
          return;
        }
        shownBefore.current = shown;
      }}
      className="
        ph-no-capture inline-flex min-h-11 items-center gap-2 rounded-md
        bg-primary px-5 py-2 font-semibold text-primary-foreground
        hover:bg-primary/90
        focus-visible:outline-2 focus-visible:outline-offset-4
        focus-visible:outline-primary
      "
    >
      <Plus aria-hidden="true" className="size-5 shrink-0" />
      Mostrar mais negócios
    </Link>
  );
}
