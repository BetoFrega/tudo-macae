"use client";

import { businessMuralFilteredEvent } from "@tudomacae/advertiser-identity/businessAnalytics";
import type { NearbyBusinessType } from "@tudomacae/advertiser-identity/businessMural";
import Link from "next/link";
import { useRouter } from "next/navigation";
import posthog from "@/integrations/analytics/posthog";
import { useEffect, useRef } from "react";
import { takeChoiceAfter, waitForTypedSearch } from "./choiceAfterSearch";
import { muralHref } from "./muralSelection";

/** Result chosen by a nearby type, until any result is on screen; the link itself is gone by then. */
let resultToFocus: string | undefined;

interface MuralResultHeadingProps {
  id: string;
  /** Changes with the search or filter, not with the number of plates shown. */
  resultKey: string;
  search: string | undefined;
  heading: string;
  announcement: string;
}

/** Tells a screen reader about each new result once: by focus after a nearby type, by the live region otherwise. */
export function MuralResultHeading({ id, resultKey, search, heading, announcement }: MuralResultHeadingProps) {
  const router = useRouter();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const lastKey = useRef(resultKey);
  const statusRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (lastKey.current === resultKey) return;
    lastKey.current = resultKey;
    const chosen = resultToFocus === resultKey;
    resultToFocus = undefined;
    if (chosen) headingRef.current?.focus();
    // A new text node, so two searches with the same words are both announced.
    else statusRef.current?.replaceChildren(announcement);

    const next = takeChoiceAfter(search);
    if (!next || next.href === resultKey) return;
    if (next.nearbyType) resultToFocus = next.href;
    router.push(next.href, { scroll: next.nearbyType });
  }, [resultKey, search, announcement, router]);

  useEffect(() => () => {
    takeChoiceAfter(undefined);
  }, []);

  return (
    <>
      <h2
        ref={headingRef}
        id={id}
        tabIndex={-1}
        className="
          ph-no-capture scroll-mt-24 text-xl font-semibold tracking-tight
          wrap-anywhere
          focus-visible:outline-2 focus-visible:outline-offset-4
          focus-visible:outline-primary
        "
      >
        {heading}
      </h2>
      <p ref={statusRef} role="status" className="sr-only" />
    </>
  );
}

export function NearbyTypeLink({ type, search }: { type: NearbyBusinessType; search: string | undefined }) {
  const { categoryId, subcategoryId } = type;
  const href = muralHref({ categoryId, subcategoryId });
  return (
    <Link
      href={href}
      prefetch={false}
      // Not called when the link opens in another tab.
      onNavigate={(event) => {
        if (waitForTypedSearch(search, () => href, { nearbyType: true })) event.preventDefault();
        else resultToFocus = href;
      }}
      onClick={() => {
        const event = businessMuralFilteredEvent({ categoryId, subcategoryId });
        posthog.capture(event.name, event.properties);
      }}
      className="
        flex min-h-11 flex-col justify-center rounded-lg border border-border
        bg-background px-4 py-3 wrap-anywhere
        hover:border-primary
        focus-visible:outline-2 focus-visible:outline-offset-2
        focus-visible:outline-primary
      "
    >
      <span className="font-semibold text-primary">{type.name}</span>
      <span className="mt-1 text-sm text-muted-foreground">{type.examples.join(" e ")}</span>
    </Link>
  );
}
