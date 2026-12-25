import type { ReactNode } from "react";

/** Where the account's request, or the way to make one, is shown. */
export function ClaimRequestSection({ children }: { children: ReactNode }) {
  return (
    <section
      aria-labelledby="business-claim-request-title"
      className="mt-10 border-t border-border pt-8"
    >
      <h2 id="business-claim-request-title" className="text-xl font-semibold">Seu pedido</h2>
      {children}
    </section>
  );
}
