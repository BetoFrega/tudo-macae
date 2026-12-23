import { readPendingClaims } from "./pendingClaims";

/** The menu keeps working without its count, so a failed read shows nothing; the panel reports it. */
export async function PendingClaimCount() {
  const queue = await readPendingClaims().catch(() => null);
  const count = (queue?.pending ?? []).reduce((total, entry) => total + entry.claims.length, 0);
  if (count === 0) return null;
  return (
    <span className={`
      ml-2 inline-flex min-w-6 justify-center rounded-full bg-primary px-2
      text-sm font-medium text-primary-foreground
    `}
    >
      {count}
      <span className="sr-only">{count === 1 ? " pedido esperando decisão" : " pedidos esperando decisão"}</span>
    </span>
  );
}
