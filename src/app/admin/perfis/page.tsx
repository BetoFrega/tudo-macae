import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@tudomacae/react-primitives/button";
import { AdminListSearch } from "@/features/admin-lists/AdminListSearch";
import { matchesSearch, parseListQuery } from "@/features/admin-lists/listQuery";
import { getAllAdvertiserProfiles } from "@/features/advertiser-profile/actions/getAllAdvertiserProfiles";
import { AdminAdvertiserProfileList } from "@/features/advertiser-profile/components/AdminAdvertiserProfileList";
import { readOwnerEmails } from "@/features/users/actions/listAllUsers";

export const metadata: Metadata = { title: "Perfis de Anunciantes" };

const filters = [{ label: "Todos" }, { value: "com-dono", label: "Com dono" }, { value: "sem-dono", label: "Sem dono" }] as const;

export default async function AdminProfilesPage({ searchParams }: PageProps<"/admin/perfis">) {
  const { search, filter } = parseListQuery(await searchParams, ["com-dono", "sem-dono"]);
  const [stored, ownerEmails] = await Promise.all([getAllAdvertiserProfiles(), readOwnerEmails()]);
  const profiles = stored
    .filter(profile => !filter || Boolean(profile.userId) === (filter === "com-dono"))
    .filter(profile => matchesSearch(search, [
      profile.title,
      profile.userId && ownerEmails.get(profile.userId),
      ...(profile.contacts ?? []).map(contact => contact.number),
    ]))
    .toSorted((left, right) => right.createdAt - left.createdAt);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-bold">Perfis de Anunciantes</h2>
        <Button asChild>
          <Link href="/admin/perfis/novo">Criar perfil reivindicável</Link>
        </Button>
      </div>

      <AdminListSearch
        label="Nome, e-mail do dono ou telefone"
        search={search}
        filter={filter}
        filters={filters}
        summary={profiles.length === 1 ? "1 perfil" : `${profiles.length} perfis`}
      />

      {profiles.length === 0
        ? (
            <div className="py-12 text-center text-muted-foreground">
              Nenhum perfil de anunciante encontrado.
            </div>
          )
        : <AdminAdvertiserProfileList profiles={profiles} ownerEmails={ownerEmails} />}
    </div>
  );
}
