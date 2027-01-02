import { CountBadge } from "@/components/ui/count-badge";
import { readPendingClaims } from "./pendingClaims";

/** The menu keeps working without its count, so a failed read shows nothing; the panel reports it. */
export async function PendingClaimCount() {
  const queue = await readPendingClaims().catch(() => null);
  const count = (queue?.pending ?? []).reduce((total, entry) => total + entry.claims.length, 0);
  return <CountBadge count={count} one="pedido esperando decisão" many="pedidos esperando decisão" />;
}
