"use client";

import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Badge } from "@tudomacae/react-primitives/badge";
import type { ProductRoleClaimName } from "@tudomacae/authentication/claims";
import { formatSaoPauloDate } from "@tudomacae/civil-time";
import { AdminListControls, AdminListMore } from "@/components/admin-list/AdminListControls";
import { StackedBody, StackedCell, StackedHead, StackedHeader, StackedRow, StackedTable } from "@/components/admin-list/StackedTable";
import { matchesSearch } from "@/components/admin-list/matchesSearch";
import { useAdminList, type AdminListFilter } from "@/components/admin-list/useAdminList";
import { setRoleClaim } from "@/features/users/actions/setRoleClaim";
import type { UserRecord } from "@/features/users/use-cases/listUsersUseCase";
import { RoleChangeDialog } from "./RoleChangeDialog";
import { hasRole, ROLE_COPY, ROLES, type RoleSelection } from "./userRoles";
import { nextSort, type SortColumn, type UserSort } from "./userSort";

interface UserListProps {
  users: UserRecord[];
  currentUserUid: string;
  sort: UserSort | undefined;
}

const filters: [AdminListFilter<UserRecord>, ...AdminListFilter<UserRecord>[]] = [
  { value: "todos", label: "Todos", includes: () => true },
  { value: "administradores", label: "Administradores", includes: user => user.isAdmin },
  { value: "editores", label: "Editores", includes: user => user.isEditor },
];

const matches = (user: UserRecord, query: string) => matchesSearch(query, [user.email, user.displayName]);

/** `kept` holds the search and filter a new sort must not discard. */
function SortableHead({ column, label, sort, kept }: { column: SortColumn; label: string; sort: UserSort | undefined; kept: Record<string, string> }) {
  const active = sort?.column === column ? sort.direction : undefined;
  const target = nextSort(sort, column);
  const Icon = active === "asc" ? ArrowUp : active === "desc" ? ArrowDown : ArrowUpDown;
  return (
    <StackedHead
      aria-sort={active === "asc" ? "ascending" : active === "desc" ? "descending" : undefined}
    >
      <Link
        href={`?${new URLSearchParams({ ...kept, ordem: target.column, direcao: target.direction }).toString()}`}
        scroll={false}
        prefetch={false}
        className="
          inline-flex items-center gap-1
          hover:text-foreground
        "
      >
        {label}
        <Icon
          aria-hidden="true"
          className={active
            ? "size-4 shrink-0"
            : `size-4 shrink-0 opacity-40`}
        />
      </Link>
    </StackedHead>
  );
}

export function UserList({ users, currentUserUid, sort }: UserListProps) {
  const list = useAdminList({ items: users, matches, filters });
  const [selected, setSelected] = useState<RoleSelection | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<string | null>(null);

  const handleBadgeClick = (user: UserRecord, role: ProductRoleClaimName) => {
    setSelected({ user, role });
    setError(null);
    setConfirmation(null);
    setIsDialogOpen(true);
  };

  const handleConfirm = async () => {
    if (!selected) return;

    setIsLoading(true);
    setError(null);

    const result = await setRoleClaim(
      selected.user.uid,
      selected.role,
      !hasRole(selected.user, selected.role),
    );

    if (result.success) {
      const roleLabel = selected.role === "admin" ? "administrativo" : "editorial";
      setConfirmation(`Acesso ${roleLabel} atualizado para ${selected.user.email ?? "o usuário"}.`);
      setIsDialogOpen(false);
      setSelected(null);
    }
    else {
      setError(result.error ?? "Erro desconhecido");
    }

    setIsLoading(false);
  };

  return (
    <div className="space-y-6">
      <AdminListControls list={list} searchLabel="Buscar por nome ou e-mail" filterLabel="Filtrar usuários" noun={["usuário", "usuários"]} />
      {confirmation && (
        <p className="text-sm text-primary" role="status" aria-live="polite">
          {confirmation}
        </p>
      )}
      <StackedTable headerHasLinks>
        <StackedHeader>
          <SortableHead column="email" kept={list.parameters} label="Email" sort={sort} />
          <SortableHead column="nome" kept={list.parameters} label="Nome" sort={sort} />
          <SortableHead column="criacao" kept={list.parameters} label="Data de Criação" sort={sort} />
          <SortableHead column="acesso" kept={list.parameters} label="Último Acesso" sort={sort} />
          {ROLES.map(role => (
            <SortableHead
              key={role}
              column={role}
              kept={list.parameters}
              label={ROLE_COPY[role].columnHeader}
              sort={sort}
            />
          ))}
        </StackedHeader>
        <StackedBody>
          {list.visible.map(user => (
            <StackedRow key={user.uid}>
              <StackedCell label="Email">{user.email ?? "-"}</StackedCell>
              <StackedCell label="Nome">{user.displayName ?? "-"}</StackedCell>
              <StackedCell
                label="Data de Criação"
                className="
                  whitespace-nowrap
                  @max-2xs:whitespace-normal
                "
              >
                {user.createdAt
                  ? formatSaoPauloDate(Date.parse(user.createdAt))
                  : "-"}
              </StackedCell>
              <StackedCell
                label="Último Acesso"
                className="
                  whitespace-nowrap
                  @max-2xs:whitespace-normal
                "
              >
                {user.lastSignIn
                  ? formatSaoPauloDate(Date.parse(user.lastSignIn))
                  : "-"}
              </StackedCell>
              {ROLES.map((role) => {
                const roleCopy = ROLE_COPY[role];
                const granted = hasRole(user, role);
                return (
                  <StackedCell label={roleCopy.columnHeader} key={role}>
                    <button
                      type="button"
                      onClick={() => handleBadgeClick(user, role)}
                      className="cursor-pointer"
                      aria-label={
                        granted
                          ? roleCopy.revokeLabel(user.email ?? "")
                          : roleCopy.grantLabel(user.email ?? "")
                      }
                    >
                      <Badge variant={granted ? "default" : "outline"}>
                        {granted ? roleCopy.grantedBadge : roleCopy.revokedBadge}
                      </Badge>
                    </button>
                  </StackedCell>
                );
              })}
            </StackedRow>
          ))}
        </StackedBody>
      </StackedTable>
      <AdminListMore list={list} />

      <RoleChangeDialog
        open={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        selected={selected}
        currentUserUid={currentUserUid}
        error={error}
        isLoading={isLoading}
        onConfirm={handleConfirm}
      />
    </div>
  );
}
