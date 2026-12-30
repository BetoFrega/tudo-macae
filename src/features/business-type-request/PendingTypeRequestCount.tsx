import { CountBadge } from "@/components/ui/count-badge";
import { readPendingTypeRequests } from "./pendingTypeRequests";

/** The menu keeps working without its count, so a failed read shows nothing; the panel reports it. */
export async function PendingTypeRequestCount() {
  const pending = await readPendingTypeRequests().catch(() => []);
  return <CountBadge count={pending.length} one="pedido de tipo esperando decisão" many="pedidos de tipo esperando decisão" />;
}
