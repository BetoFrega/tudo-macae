"use client";

import Link from "next/link";
import { Badge } from "@tudomacae/react-primitives/badge";
import { Button } from "@tudomacae/react-primitives/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@tudomacae/react-primitives/table";
import { formatSaoPauloDate } from "@tudomacae/civil-time";
import { ContactDetails, OwnerDetails } from "@/components/admin-list/AdminListCells";
import { AdminListControls, AdminListMore } from "@/components/admin-list/AdminListControls";
import { matchesSearch } from "@/components/admin-list/matchesSearch";
import type { OwnerAccount } from "@/components/admin-list/ownerAccount";
import { useAdminList, type AdminListFilter } from "@/components/admin-list/useAdminList";

export interface AdminProfile {
  id: string;
  title: string;
  /** Absent on an owned Perfil its owner never classified. */
  identityType?: "personal" | "business";
  claimable: boolean;
  trashed: boolean;
  owner?: OwnerAccount;
  phones: string[];
  createdAt: number;
  updatedAt?: number;
}

const filters: [AdminListFilter<AdminProfile>, ...AdminListFilter<AdminProfile>[]] = [
  { value: "todos", label: "Todos", includes: () => true },
  { value: "reivindicaveis", label: "Reivindicáveis", includes: profile => profile.claimable && !profile.trashed },
  { value: "negocios", label: "Negócios com dono", includes: profile => profile.identityType === "business" && !profile.claimable && !profile.trashed },
  { value: "pessoas", label: "Pessoas", includes: profile => profile.identityType === "personal" && !profile.trashed },
  { value: "lixeira", label: "Na lixeira", includes: profile => profile.trashed },
];

const matches = ({ title, owner, phones }: AdminProfile, query: string) => matchesSearch(query, [title, owner?.name, owner?.email], phones);

export function AdminAdvertiserProfileList({ profiles }: { profiles: AdminProfile[] }) {
  const list = useAdminList({ items: profiles, matches, filters });
  return (
    <div className="space-y-6">
      <AdminListControls list={list} searchLabel="Buscar por nome, dono ou telefone" filterLabel="Filtrar perfis" noun={["perfil", "perfis"]} />
      {list.total > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Título</TableHead>
              <TableHead scope="col">Dono</TableHead>
              <TableHead scope="col">Contato</TableHead>
              <TableHead scope="col">Data de Criação</TableHead>
              <TableHead scope="col">Última Atualização</TableHead>
              <TableHead scope="col">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.visible.map(profile => (
              <TableRow key={profile.id}>
                <TableCell className="max-w-xs whitespace-normal">
                  <div className="flex flex-wrap items-center gap-2">
                    <span>{profile.title || "Sem título"}</span>
                    {profile.claimable && <Badge variant="secondary">Reivindicável</Badge>}
                    {profile.trashed && <Badge variant="outline">Na lixeira</Badge>}
                  </div>
                </TableCell>
                <TableCell><OwnerDetails owner={profile.owner} /></TableCell>
                <TableCell><ContactDetails phones={profile.phones} /></TableCell>
                <TableCell>{formatSaoPauloDate(profile.createdAt)}</TableCell>
                <TableCell>{profile.updatedAt ? formatSaoPauloDate(profile.updatedAt) : "-"}</TableCell>
                <TableCell>
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" asChild>
                      <Link href={`/admin/perfis/${profile.id}`}>Editar</Link>
                    </Button>
                    {/* The advertiser page redirects a public Business to its canonical address. */}
                    {!profile.trashed && (
                      <Button variant="ghost" size="sm" asChild>
                        <Link href={`/anunciante/${profile.id}`} prefetch={false} aria-label={`Ver página de ${profile.title || "perfil sem título"}`}>Ver página</Link>
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <AdminListMore list={list} />
    </div>
  );
}
