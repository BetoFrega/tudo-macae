import type { Metadata } from "next";
import { AdminListSearch } from "@/features/admin-lists/AdminListSearch";
import { matchesSearch, parseListQuery } from "@/features/admin-lists/listQuery";
import { getAllAdvertiserProfiles } from "@/features/advertiser-profile/actions/getAllAdvertiserProfiles";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { listAllUsers } from "@/features/users/actions/listAllUsers";
import { UserList } from "@/features/users/components/UserList";
import { parseUserSort, sortUsers } from "@/features/users/components/userSort";

export const metadata: Metadata = { title: "Usuários" };

const filters = [{ label: "Todos" }, { value: "administradores", label: "Administradores" }, { value: "editores", label: "Editores" }] as const;

export default async function AdminUsersPage(
  { searchParams }: PageProps<"/admin/usuarios">,
) {
  const query = await searchParams;
  const sort = parseUserSort(query);
  const { search, filter } = parseListQuery(query, ["administradores", "editores"]);
  const [storedUsers, profiles, currentUser] = await Promise.all([
    listAllUsers(),
    getAllAdvertiserProfiles(),
    getCurrentUser(),
  ]);
  const users = sortUsers(
    storedUsers
      .filter(user => !filter || (filter === "administradores" ? user.isAdmin : user.isEditor))
      .filter(user => matchesSearch(search, [user.email, user.displayName])),
    sort,
  );
  const profileCounts = new Map<string, number>();
  for (const { userId } of profiles) {
    if (userId) profileCounts.set(userId, (profileCounts.get(userId) ?? 0) + 1);
  }

  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-bold">Usuários</h2>

      <AdminListSearch
        label="E-mail ou nome"
        search={search}
        keep={{ ordem: sort?.column, direcao: sort?.direction }}
        filter={filter}
        filters={filters}
        summary={users.length === 1 ? "1 usuário" : `${users.length} usuários`}
      />

      <UserList
        users={users}
        currentUserUid={currentUser?.uid ?? ""}
        sort={sort}
        keep={{ busca: search, filtro: filter }}
        profileCounts={profileCounts}
      />

      {users.length === 0 && (
        <div className="py-12 text-center text-muted-foreground">
          Nenhum usuário encontrado.
        </div>
      )}
    </div>
  );
}
