"use client";

import { useRef, type KeyboardEvent } from "react";

/** The tabs of a page preview. Each one is the label of the panel `page-version`. */
export function PageVersionTabs<Tab extends string>({ tabs, selected, select }: { tabs: readonly { id: Tab; label: string }[]; selected: Tab; select: (tab: Tab) => void }) {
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
