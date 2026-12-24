"use client";

import Link from "next/link";
import { Badge } from "@tudomacae/react-primitives/badge";
import { Button } from "@tudomacae/react-primitives/button";
import { formatSaoPauloDate } from "@tudomacae/civil-time";
import { ContactDetails, OwnerDetails } from "@/components/admin-list/AdminListCells";
import { AdminListControls, AdminListMore } from "@/components/admin-list/AdminListControls";
import { ModerationBadge } from "@/features/moderation/ModerationBadge";
import { StackedBody, StackedCell, StackedHead, StackedHeader, StackedRow, StackedTable } from "@/components/admin-list/StackedTable";
import { matchesSearch } from "@/components/admin-list/matchesSearch";
import type { OwnerAccount } from "@/components/admin-list/ownerAccount";
import { useAdminList, type AdminListFilter } from "@/components/admin-list/useAdminList";

export interface AdminProfile {
  id: string;
  title: string;
  claimable: boolean;
  trashed: boolean;
  hidden: boolean;
  owner?: OwnerAccount;
  phones: string[];
  createdAt: number;
  updatedAt?: number;
}

const filters: [AdminListFilter<AdminProfile>, ...AdminListFilter<AdminProfile>[]] = [
  { value: "todos", label: "Todos", includes: () => true },
  { value: "reivindicaveis", label: "Reivindicáveis", includes: profile => profile.claimable && !profile.trashed },
  { value: "com-dono", label: "Com dono", includes: profile => !profile.claimable && !profile.trashed },
  { value: "ocultos", label: "Ocultos", includes: profile => profile.hidden && !profile.trashed },
  { value: "lixeira", label: "Na lixeira", includes: profile => profile.trashed },
];

const [allFilter, ...otherFilters] = filters;
/** The hidden filter appears once something is hidden. */
const filtersFor = (items: AdminProfile[]): typeof filters => items.some(({ hidden }) => hidden) ? filters : [allFilter, ...otherFilters.filter(({ value }) => value !== "ocultos")];

const matches = ({ title, owner, phones }: AdminProfile, query: string) => matchesSearch(query, [title, owner?.name, owner?.email], phones);

export function AdminAdvertiserProfileList({ profiles }: { profiles: AdminProfile[] }) {
  const list = useAdminList({ items: profiles, matches, filters: filtersFor(profiles) });
  return (
    <div className="space-y-6">
      <AdminListControls list={list} searchLabel="Buscar por nome, dono ou telefone" filterLabel="Filtrar perfis" noun={["perfil", "perfis"]} />
      {list.total > 0 && (
        <StackedTable>
          <StackedHeader>
            <StackedHead>Título</StackedHead>
            <StackedHead>Dono</StackedHead>
            <StackedHead>Contato</StackedHead>
            <StackedHead>Data de Criação</StackedHead>
            <StackedHead>Última Atualização</StackedHead>
            <StackedHead>Ações</StackedHead>
          </StackedHeader>
          <StackedBody>
            {list.visible.map(profile => (
              <StackedRow key={profile.id}>
                <StackedCell label="Título" className="@3xl:max-w-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span>{profile.title || "Sem título"}</span>
                    {profile.claimable && <Badge variant="secondary">Reivindicável</Badge>}
                    {profile.trashed && <Badge variant="outline">Na lixeira</Badge>}
                    {profile.hidden && <ModerationBadge />}
                  </div>
                </StackedCell>
                <StackedCell label="Dono"><OwnerDetails owner={profile.owner} /></StackedCell>
                <StackedCell label="Contato"><ContactDetails phones={profile.phones} /></StackedCell>
                <StackedCell
                  label="Data de Criação"
                  className="
                    whitespace-nowrap
                    @max-2xs:whitespace-normal
                  "
                >
                  {formatSaoPauloDate(profile.createdAt)}
                </StackedCell>
                <StackedCell
                  label="Última Atualização"
                  className="
                    whitespace-nowrap
                    @max-2xs:whitespace-normal
                  "
                >
                  {profile.updatedAt ? formatSaoPauloDate(profile.updatedAt) : "-"}
                </StackedCell>
                <StackedCell label="Ações">
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" size="sm" asChild>
                      <Link href={`/admin/perfis/${profile.id}`}>Editar</Link>
                    </Button>
                    {/* The advertiser page redirects a public Business to its canonical address. */}
                    {!profile.trashed && !profile.hidden && (
                      <Button variant="ghost" size="sm" wrap asChild>
                        <Link href={`/anunciante/${profile.id}`} prefetch={false} aria-label={`Ver página de ${profile.title || "perfil sem título"}`}>Ver página</Link>
                      </Button>
                    )}
                  </div>
                </StackedCell>
              </StackedRow>
            ))}
          </StackedBody>
        </StackedTable>
      )}
      <AdminListMore list={list} />
    </div>
  );
}
