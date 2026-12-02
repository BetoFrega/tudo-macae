import type { UserRecord } from "@/features/users/use-cases/listUsersUseCase";

export type SortDirection = "asc" | "desc";

/** URL values of `?ordem=`, one per sortable column. */
export const SORT_COLUMNS = ["email", "nome", "criacao", "acesso", "admin", "editor"] as const;
export type SortColumn = (typeof SORT_COLUMNS)[number];

export interface UserSort {
  column: SortColumn;
  direction: SortDirection;
}

type SortValue = string | number | undefined;

const collator = new Intl.Collator("pt-BR", { sensitivity: "base", numeric: true });

const dateValue = (iso: string | undefined) => (iso ? Date.parse(iso) : undefined);

const COLUMN_VALUE: Record<SortColumn, (user: UserRecord) => SortValue> = {
  email: user => user.email,
  nome: user => user.displayName,
  criacao: user => dateValue(user.createdAt),
  acesso: user => dateValue(user.lastSignIn),
  admin: user => Number(user.isAdmin),
  editor: user => Number(user.isEditor),
};

/**
 * The direction a column takes on its first click: dates and roles open with
 * the most recent or granted rows on top, text opens alphabetically.
 */
export const FIRST_DIRECTION: Record<SortColumn, SortDirection> = {
  email: "asc",
  nome: "asc",
  criacao: "desc",
  acesso: "desc",
  admin: "desc",
  editor: "desc",
};

type SearchParamValue = string | string[] | undefined;

/** Reads `?ordem=&direcao=`; an unknown column means the list keeps its stored order. */
export function parseUserSort(query: Record<string, SearchParamValue>): UserSort | undefined {
  const column = SORT_COLUMNS.find(candidate => candidate === query.ordem);
  if (!column) return undefined;
  const direction = query.direcao === "asc" || query.direcao === "desc"
    ? query.direcao
    : FIRST_DIRECTION[column];
  return { column, direction };
}

function compareValues(a: SortValue, b: SortValue): number {
  if (typeof a === "string" && typeof b === "string") return collator.compare(a, b);
  return (a as number) - (b as number);
}

/**
 * Users without a value in the sorted column (no name, never signed in) stay
 * at the bottom in both directions; ties fall back to email.
 */
export function sortUsers(users: UserRecord[], sort: UserSort | undefined): UserRecord[] {
  if (!sort) return users;
  const valueOf = COLUMN_VALUE[sort.column];
  const sign = sort.direction === "asc" ? 1 : -1;
  return users.toSorted((left, right) => {
    const a = valueOf(left);
    const b = valueOf(right);
    if (a === undefined || b === undefined) {
      if (a !== b) return a === undefined ? 1 : -1;
    }
    else {
      const byColumn = compareValues(a, b);
      if (byColumn !== 0) return sign * byColumn;
    }
    return collator.compare(left.email ?? "", right.email ?? "");
  });
}

/** The sort a header link applies: the same column flips, another column starts fresh. */
export function nextSort(current: UserSort | undefined, column: SortColumn): UserSort {
  if (current?.column === column) {
    return { column, direction: current.direction === "asc" ? "desc" : "asc" };
  }
  return { column, direction: FIRST_DIRECTION[column] };
}
