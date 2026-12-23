"use client";

import Link from "next/link";
import { Badge } from "@tudomacae/react-primitives/badge";
import {
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
} from "@tudomacae/react-primitives/table";
import type { AdStatus } from "@tudomacae/ads/types";
import { ModerationBadge } from "@/features/moderation/ModerationBadge";
import { formatSaoPauloDate } from "@tudomacae/civil-time";
import { Button } from "@tudomacae/react-primitives/button";
import { ContactDetails, OwnerDetails } from "@/components/admin-list/AdminListCells";
import { AdminListControls, AdminListMore } from "@/components/admin-list/AdminListControls";
import { StackedCell, StackedRow, StackedTable } from "@/components/admin-list/StackedTable";
import { matchesSearch } from "@/components/admin-list/matchesSearch";
import type { OwnerAccount } from "@/components/admin-list/ownerAccount";
import { useAdminList, type AdminListFilter } from "@/components/admin-list/useAdminList";

export interface AdminAd {
  id: string;
  title: string;
  slug: string;
  status: AdStatus;
  createdAt: number;
  categoryName: string;
  subcategoryName: string;
  hidden?: boolean;
  advertiser?: { id: string; title: string };
  owner?: OwnerAccount;
  phones: string[];
}

const filters: [AdminListFilter<AdminAd>, ...AdminListFilter<AdminAd>[]] = [
  { value: "todos", label: "Todos", includes: () => true },
  { value: "ativos", label: "Ativos", includes: ad => ad.status === "active" },
  { value: "pausados", label: "Pausados", includes: ad => ad.status === "paused" },
  { value: "ocultos", label: "Ocultos", includes: ad => ad.hidden === true },
];

const [allFilter, ...otherFilters] = filters;
/** The hidden filter appears once something is hidden. */
const filtersFor = (items: AdminAd[]): typeof filters => items.some(({ hidden }) => hidden) ? filters : [allFilter, ...otherFilters.filter(({ value }) => value !== "ocultos")];

const matches = ({ title, advertiser, owner, phones }: AdminAd, query: string) =>
  matchesSearch(query, [title, advertiser?.title, owner?.name, owner?.email], phones);

export function AdminAdList({ ads, canModerate }: { ads: AdminAd[]; canModerate: boolean }) {
  const list = useAdminList({ items: ads, matches, filters: filtersFor(ads) });

  return (
    <div className="space-y-6">
      <AdminListControls list={list} searchLabel="Buscar por título, anunciante, dono ou telefone" filterLabel="Filtrar anúncios" noun={["anúncio", "anúncios"]} />
      {list.total > 0 && (
        <StackedTable>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Anúncio</TableHead>
              <TableHead scope="col">Anunciante</TableHead>
              <TableHead scope="col">Dono</TableHead>
              <TableHead scope="col">Contato</TableHead>
              <TableHead scope="col">Categoria</TableHead>
              <TableHead scope="col">Data de Criação</TableHead>
              <TableHead scope="col">Status</TableHead>
              {canModerate && <TableHead scope="col">Ações</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.visible.map(ad => (
              <StackedRow key={ad.id}>
                <StackedCell label="Anúncio" className="@3xl:max-w-xs">
                  <Link
                    href={ad.hidden ? `/admin/anuncios/${ad.id}` : `/anuncio/${ad.id}/${ad.slug}`}
                    className={`
                      line-clamp-2
                      hover:underline
                    `}
                  >
                    {ad.title}
                  </Link>
                  {ad.hidden && <ModerationBadge />}
                </StackedCell>
                <StackedCell
                  label="Anunciante"
                  className="@3xl:max-w-48"
                >
                  {ad.advertiser
                    ? (
                        <Link
                          href={`/admin/perfis/${ad.advertiser.id}`}
                          prefetch={false}
                          className="hover:underline"
                        >
                          {ad.advertiser.title || "Sem título"}
                        </Link>
                      )
                    : <span className="text-muted-foreground">Sem perfil</span>}
                </StackedCell>
                <StackedCell label="Dono"><OwnerDetails owner={ad.owner} /></StackedCell>
                <StackedCell label="Contato"><ContactDetails phones={ad.phones} /></StackedCell>
                <StackedCell label="Categoria">
                  <span className="block">{ad.categoryName}</span>
                  <span className="block text-muted-foreground">{ad.subcategoryName}</span>
                </StackedCell>
                <StackedCell
                  label="Data de Criação"
                  className="whitespace-nowrap"
                >
                  {formatSaoPauloDate(ad.createdAt)}
                </StackedCell>
                <StackedCell label="Status">
                  <Badge
                    variant={ad.status === "active" ? "default" : "outline"}
                    className={
                      ad.status === "active"
                        ? `
                          bg-primary
                          hover:bg-primary/90
                        `
                        : "text-muted-foreground"
                    }
                  >
                    {ad.status === "active" ? "Ativo" : "Pausado"}
                  </Badge>
                </StackedCell>
                {canModerate && (
                  <StackedCell label="Ações">
                    <Button variant="outline" size="sm" asChild>
                      <Link href={`/admin/anuncios/${ad.id}`} aria-label={`Moderar: ${ad.title}`}>Moderar</Link>
                    </Button>
                  </StackedCell>
                )}
              </StackedRow>
            ))}
          </TableBody>
        </StackedTable>
      )}
      <AdminListMore list={list} />
    </div>
  );
}
