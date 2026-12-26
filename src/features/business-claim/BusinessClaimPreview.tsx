"use client";

import Link from "next/link";
import posthog from "@/integrations/analytics/posthog";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { businessClaimPreviewEvent } from "@tudomacae/advertiser-identity/businessAnalytics";
import { businessClaimPath, type ResolvedBusinessActivity } from "@tudomacae/advertiser-identity/businessPresentation";
import { Button } from "@tudomacae/react-primitives/button";
import { CurrentPage, ImprovedPage, WhatsAppLink, type MockedBusiness } from "./BusinessPageMockup";
import { PageDraftForm } from "./PageDraftForm";
import { usePageDraft, type PageDraft } from "./pageDraft";

const tabs = [
  { id: "today", label: "Hoje" },
  { id: "improved", label: "Como pode ficar" },
  { id: "whatsapp", label: "No WhatsApp" },
] as const;
type Tab = typeof tabs[number]["id"];

function withDraft(business: MockedBusiness, draft: PageDraft | null): MockedBusiness {
  return {
    ...business,
    ...(draft?.description !== undefined ? { description: draft.description } : {}),
    ...(draft?.photo ? { photoURL: draft.photo } : {}),
    contacts: (draft?.contacts ?? business.contacts).filter(contact => contact.number !== ""),
  };
}

function TabList({ selected, select }: { selected: Tab; select: (tab: Tab) => void }) {
  const list = useRef<HTMLDivElement>(null);
  function move(event: KeyboardEvent) {
    // Alt+arrow and the like belong to the browser, which goes back a page with them.
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const position = tabs.findIndex(tab => tab.id === selected);
    const target = { ArrowRight: position + 1, ArrowLeft: position - 1, Home: 0, End: tabs.length - 1 }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    const next = (target + tabs.length) % tabs.length;
    select(tabs[next]!.id);
    list.current?.querySelectorAll<HTMLElement>("[role=tab]")[next]?.focus();
  }
  return (
    <div
      ref={list}
      role="tablist"
      aria-label="Versões da página"
      className="flex flex-wrap gap-2"
      onKeyDown={move}
    >
      {tabs.map(tab => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          id={`tab-${tab.id}`}
          aria-selected={tab.id === selected}
          aria-controls="page-version"
          tabIndex={tab.id === selected ? 0 : -1}
          onClick={() => select(tab.id)}
          className="
            min-h-11 rounded-md border border-primary px-3 py-2 text-sm
            font-semibold text-primary
            focus-visible:outline-2 focus-visible:outline-offset-2
            focus-visible:outline-primary
            aria-selected:bg-primary aria-selected:text-primary-foreground
          "
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

/** Compares the page of today with the one its owner can have. `children` is what the person reads before asking for it. */
export function BusinessClaimPreview({ business, activities, origin, source, children }: {
  business: MockedBusiness;
  activities: ResolvedBusinessActivity[];
  origin: string;
  source: string;
  children: ReactNode;
}) {
  const [tab, setTab] = useState<Tab>("today");
  const pageDraft = usePageDraft(business.id, business);
  const { draft } = pageDraft;
  const improved = withDraft(business, draft);
  const reported = useRef(new Set<string>());

  function reportOnce(step: "opened" | "improved_viewed") {
    if (reported.current.has(step)) return;
    reported.current.add(step);
    const event = businessClaimPreviewEvent({ source, businessId: business.id, step });
    posthog.capture(event.name, event.properties);
  }
  useEffect(() => reportOnce("opened"));

  return (
    <>
      {/* `ph-no-capture` keeps what the person writes out of autocapture. */}
      <section aria-label="Compare a página" className="ph-no-capture mt-6">
        <TabList
          selected={tab}
          select={(next) => {
            setTab(next);
            if (next === "improved") reportOnce("improved_viewed");
          }}
        />
        <div
          role="tabpanel"
          id="page-version"
          aria-labelledby={`tab-${tab}`}
          tabIndex={0}
          className="
            mt-4
            focus-visible:outline-2 focus-visible:outline-offset-4
            focus-visible:outline-primary
          "
        >
          <h2 className="sr-only">{tabs.find(({ id }) => id === tab)?.label}</h2>
          {tab === "today" && <CurrentPage business={business} activities={activities} />}
          {tab === "improved" && (
            <div className="
              grid grid-cols-[minmax(0,1fr)] gap-8
              md:grid-cols-2
            "
            >
              <ImprovedPage business={improved} activities={activities} />
              <PageDraftForm improved={improved} pageDraft={pageDraft} />
            </div>
          )}
          {tab === "whatsapp" && <WhatsAppLink business={improved} origin={origin} />}
        </div>
      </section>
      {children}
      <Button
        asChild
        size="lg"
        className="
          mt-6 h-auto min-h-12 w-full whitespace-normal
          sm:w-auto
        "
      >
        <Link
          href={businessClaimPath(business)}
          onClick={() => {
            const event = businessClaimPreviewEvent({ source, businessId: business.id, step: "claim_followed", hasDraft: draft !== null });
            posthog.capture(event.name, event.properties);
          }}
        >
          É minha, quero assumir
        </Link>
      </Button>
    </>
  );
}
