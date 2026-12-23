"use client";

import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Badge } from "@tudomacae/react-primitives/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@tudomacae/react-primitives/table";
import type { ProductRoleClaimName } from "@tudomacae/authentication/claims";
import { formatSaoPauloDate } from "@tudomacae/civil-time";
import { listHref } from "@/features/admin-lists/listQuery";
import { setRoleClaim } from "@/features/users/actions/setRoleClaim";
import type { UserRecord } from "@/features/users/use-cases/listUsersUseCase";
import { RoleChangeDialog } from "./RoleChangeDialog";
import { hasRole, ROLE_COPY, ROLES, type RoleSelection } from "./userRoles";
import { nextSort, type SortColumn, type UserSort } from "./userSort";

interface UserListProps {
  users: UserRecord[];
  currentUserUid: string;
  sort: UserSort | undefined;
  /** The search and filter in the URL, kept when a header changes the order. */
  keep?: Record<string, string | undefined>;
  /** How many Advertiser Profiles each account owns, by `uid`. */
  profileCounts: ReadonlyMap<string, number>;
}

function SortableHead({ column, label, sort, keep }: { column: SortColumn; label: string; sort: UserSort | undefined; keep: Record<string, string | undefined> }) {
  const active = sort?.column === column ? sort.direction : undefined;
  const target = nextSort(sort, column);
  const Icon = active === "asc" ? ArrowUp : active === "desc" ? ArrowDown : ArrowUpDown;
  return (
    <TableHead
      scope="col"
      aria-sort={active === "asc" ? "ascending" : active === "desc" ? "descending" : undefined}
    >
      <Link
        href={listHref({ ...keep, ordem: target.column, direcao: target.direction })}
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
            ? "size-4"
            : `size-4 opacity-40`}
        />
      </Link>
    </TableHead>
  );
}

function OwnedProfiles({ email, count }: { email: string | undefined; count: number }) {
  if (count === 0 || !email) return count === 0 ? "Nenhum" : count;
  return (
    <Link
      href={`/admin/perfis?busca=${encodeURIComponent(email)}`}
      className="whitespace-nowrap underline"
      prefetch={false}
    >
      {count === 1 ? "1 perfil" : `${count} perfis`}
    </Link>
  );
}

export function UserList({ users, currentUserUid, sort, keep = {}, profileCounts }: UserListProps) {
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
    <>
      {confirmation && (
        <p className="text-sm text-primary" role="status" aria-live="polite">
          {confirmation}
        </p>
      )}
      <Table>
        <TableHeader>
          <TableRow>
            <SortableHead column="email" label="Email" sort={sort} keep={keep} />
            <SortableHead column="nome" label="Nome" sort={sort} keep={keep} />
            <SortableHead column="criacao" label="Data de Criação" sort={sort} keep={keep} />
            <SortableHead column="acesso" label="Último Acesso" sort={sort} keep={keep} />
            <TableHead scope="col">Perfis</TableHead>
            {ROLES.map(role => (
              <SortableHead
                key={role}
                column={role}
                label={ROLE_COPY[role].columnHeader}
                sort={sort}
                keep={keep}
              />
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {users.map(user => (
            <TableRow key={user.uid}>
              <TableCell>{user.email ?? "-"}</TableCell>
              <TableCell>{user.displayName ?? "-"}</TableCell>
              <TableCell>
                {user.createdAt
                  ? formatSaoPauloDate(Date.parse(user.createdAt))
                  : "-"}
              </TableCell>
              <TableCell>
                {user.lastSignIn
                  ? formatSaoPauloDate(Date.parse(user.lastSignIn))
                  : "-"}
              </TableCell>
              <TableCell>
                <OwnedProfiles email={user.email} count={profileCounts.get(user.uid) ?? 0} />
              </TableCell>
              {ROLES.map((role) => {
                const roleCopy = ROLE_COPY[role];
                const granted = hasRole(user, role);
                return (
                  <TableCell key={role}>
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
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <RoleChangeDialog
        open={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        selected={selected}
        currentUserUid={currentUserUid}
        error={error}
        isLoading={isLoading}
        onConfirm={handleConfirm}
      />
    </>
  );
}
