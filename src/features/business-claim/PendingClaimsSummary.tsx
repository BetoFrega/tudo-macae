import Link from "next/link";
import { connection } from "next/server";
import { formatElapsed } from "@tudomacae/civil-time";
import { pendingClaimAnchor, readPendingBusinessClaims } from "./pendingBusinessClaims";

/** The dashboard's list of what waits for the administrator, oldest first. */
export async function PendingClaimsSummary() {
  await connection();
  const read = await readPendingBusinessClaims().catch(() => null);
  if (!read) return <p role="status">Não foi possível carregar os pedidos agora. Abra Pedidos de negócios para tentar de novo.</p>;
  const { pending, readAt } = read;
  if (pending.length === 0) return <p role="status">Nenhum pedido espera a sua decisão.</p>;
  return (
    <ul className="divide-y divide-border rounded-lg border border-border">
      {pending.map(({ businessId, title, claims, contest }) => (
        <li key={businessId}>
          <Link
            href={`/admin/reivindicacoes#${pendingClaimAnchor(businessId)}`}
            className="
              flex min-h-11 flex-wrap items-center justify-between gap-x-4
              gap-y-1 p-4
              hover:bg-accent
            "
          >
            <span className="
              font-medium text-primary underline underline-offset-4
            "
            >
              {title || businessId}
            </span>
            <span className="text-sm text-muted-foreground">
              {contest ? "Contestação enviada" : claims.length > 1 ? `${claims.length} pedidos, o primeiro enviado` : "Pedido enviado"}
              {" "}
              {formatElapsed(Math.min(...claims.map(claim => claim.submittedAt)), readAt)}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
