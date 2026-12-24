import type { ReactNode } from "react";
import { PageExits } from "./page-exits";

/** A page that has nothing to show: what happened, then ways out. `children` go before the links. */
export function DeadEndPage({ title, description, children }: { title: string; description: string; children?: ReactNode }) {
  return (
    <main className="container mx-auto max-w-2xl px-4 py-12">
      <h1 className="text-3xl font-bold tracking-tight text-balance">{title}</h1>
      <p className="mt-2 text-muted-foreground">{description}</p>
      {children}
      <PageExits />
    </main>
  );
}
