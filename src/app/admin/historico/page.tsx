import type { Metadata } from "next";
import Link from "next/link";
import { forbidden, notFound, unauthorized } from "next/navigation";
import { connection } from "next/server";
import { Button } from "@tudomacae/react-primitives/button";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { AdministrativeHistoryList } from "@/features/moderation/AdministrativeHistoryList";
import { contentModerationVisible } from "@/integrations/advertiser-identity/contentModerationVisibility";
import { moderation } from "@/packages/classifieds-api/moderation";

export const metadata: Metadata = { title: "Histórico da administração | Tudo Macaé" };

/** The page renders together with its layout, so it checks the role before reading. */
export default async function AdministrativeHistoryPage({ searchParams }: { searchParams: Promise<{ antes?: string | string[] }> }) {
  await connection();
  if (!await contentModerationVisible()) notFound();
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!user.isAdmin) return forbidden();
  const { antes } = await searchParams;
  const cursor = typeof antes === "string" ? antes : undefined;
  const { items, nextCursor } = await moderation.history(cursor ? { cursor } : {});
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold wrap-anywhere">Histórico</h2>
        <p className="mt-2 max-w-prose text-muted-foreground">
          Ocultações, exclusões, pedidos de negócios decididos e mudanças de papel. Decisões sobre conteúdo ficam guardadas por dois anos, pedidos de revisão por 180 dias e o restante por um ano.
        </p>
      </div>
      {items.length === 0
        ? <p role="status">{cursor ? "Não há registros mais antigos." : "Nenhuma decisão registrada."}</p>
        : <AdministrativeHistoryList items={items} />}
      <nav aria-label="Páginas do histórico" className="flex flex-wrap gap-3">
        {cursor && <Button asChild variant="outline" className="min-h-11"><Link href="/admin/historico">Mais recentes</Link></Button>}
        {nextCursor && <Button asChild variant="outline" className="min-h-11"><Link href={`/admin/historico?antes=${encodeURIComponent(nextCursor)}`}>Mais antigos</Link></Button>}
      </nav>
    </div>
  );
}
