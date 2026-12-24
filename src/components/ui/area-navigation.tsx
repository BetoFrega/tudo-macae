"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

type AreaNavigationItem = {
  href: string;
  label: string;
  /** Rendered after the label, inside the link. */
  badge?: React.ReactNode;
};

export function AreaNavigation({ items, label }: { items: AreaNavigationItem[]; label?: string }) {
  const pathname = usePathname();
  const currentHref = items
    .filter(item => pathname === item.href || pathname.startsWith(`${item.href}/`))
    .sort((left, right) => right.href.length - left.href.length)[0]?.href;

  return (
    <nav
      aria-label={label}
      className={`
        grid
        grid-cols-[repeat(auto-fill,minmax(min(100%,max(8.5rem,50%-0.25rem)),1fr))]
        gap-2
        sm:grid-cols-[repeat(auto-fill,minmax(max(8.5rem,(100%-1rem)/3),1fr))]
        md:flex md:flex-col
      `}
    >
      {items.map((item) => {
        const isCurrent = currentHref === item.href;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={isCurrent ? "page" : undefined}
            className={`
              min-h-11 rounded-sm p-2
              hover:bg-accent
              ${isCurrent ? "bg-accent font-medium text-primary" : ""}
            `}
          >
            {item.label}
            {item.badge}
          </Link>
        );
      })}
    </nav>
  );
}
