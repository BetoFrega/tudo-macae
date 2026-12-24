import Link from "next/link";
import { formatElapsedTime } from "@tudomacae/civil-time";
import { claimReviewPath, readPendingClaims } from "./pendingClaims";

/** The queue holds the rest; the panel stays short so the other areas remain in reach. */
const shownClaims = 5;

function PanelSection({ children }: { children: React.ReactNode }) {
  return (
    <section
      aria-labelledby="pending-claims"
      className="space-y-4 rounded-lg border border-border p-4"
    >
      <h2 id="pending-claims" className="text-xl font-semibold wrap-break-word">Pedidos esperando decisão</h2>
      {children}
    </section>
  );
}

const linkClass = "inline-flex min-h-11 items-center text-primary underline underline-offset-4";

/** What waits for an administrator, oldest first, with how long each request has waited. */
export async function PendingClaimsPanel() {
  const queue = await readPendingClaims().catch(() => null);
  if (!queue) return (
    <PanelSection>
      <p>Não foi possível carregar os pedidos agora.</p>
      <Link href="/admin/reivindicacoes" className={linkClass}>Abrir a fila de pedidos</Link>
    </PanelSection>
  );
  const claims = queue.pending
    .flatMap(({ claims, ...business }) => claims.map(claim => ({ ...claim, title: business.title || business.businessId, contest: Boolean(business.contest) })))
    .sort((left, right) => left.submittedAt - right.submittedAt);
  if (claims.length === 0) return <PanelSection><p>Nenhum pedido esperando decisão.</p></PanelSection>;
  return (
    <PanelSection>
      <ul className="divide-y divide-border">
        {claims.slice(0, shownClaims).map(claim => (
          <li key={claim.id} className="py-2">
            <Link href={claimReviewPath(claim.id)} className={linkClass}>{claim.title}</Link>
            <p className="text-sm text-muted-foreground">
              {`${claim.contest ? "Contestação" : "Pedido"} de ${claim.responsibleName}, ${formatElapsedTime(claim.submittedAt, queue.readAt)}`}
            </p>
          </li>
        ))}
      </ul>
      {claims.length > shownClaims && (
        <Link href="/admin/reivindicacoes" className={linkClass}>
          {`Ver os ${claims.length} pedidos`}
        </Link>
      )}
    </PanelSection>
  );
}
