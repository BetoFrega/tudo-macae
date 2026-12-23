import { Badge } from "@tudomacae/react-primitives/badge";
import { readPendingBusinessClaims } from "./pendingBusinessClaims";

/** Shows how many requests wait beside the menu item. A failed read shows no count and never breaks the menu. */
export async function PendingClaimsCount() {
  const read = await readPendingBusinessClaims().catch(() => null);
  const count = (read?.pending ?? []).reduce((total, entry) => total + entry.claims.length, 0);
  if (count === 0) return null;
  return (
    <Badge variant="destructive">
      {count}
      <span className="sr-only">{count === 1 ? " pedido espera decisão" : " pedidos esperam decisão"}</span>
    </Badge>
  );
}
