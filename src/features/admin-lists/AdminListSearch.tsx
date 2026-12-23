import Link from "next/link";
import { Button } from "@tudomacae/react-primitives/button";
import { Input } from "@tudomacae/react-primitives/input";
import { Label } from "@tudomacae/react-primitives/label";
import { listHref } from "./listQuery";

interface AdminListSearchProps {
  /** Says which fields the search covers, such as "Nome, e-mail ou telefone". */
  label: string;
  search: string;
  /** Other query values of the list, such as its order, kept while the search and the filter change. */
  keep?: Record<string, string | undefined>;
  filter?: string | undefined;
  /** An option without `value` lists everything. */
  filters?: readonly { value?: string; label: string }[];
  /** How many rows the list shows, ready to read, such as "3 perfis". */
  summary: string;
}

/** The search box and filters above an administrative list. Both live in the URL, so a filtered list can be linked and reloaded. */
export function AdminListSearch({ label, search, keep = {}, filter, filters = [], summary }: AdminListSearchProps) {
  const kept = Object.entries({ ...keep, filtro: filter }).filter((entry): entry is [string, string] => Boolean(entry[1]));
  return (
    <div className="space-y-3">
      <form
        role="search"
        aria-label="Buscar nesta lista"
        className="flex flex-wrap items-end gap-2"
      >
        {kept.map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        <div className="
          min-w-0 flex-1 basis-64 space-y-1
          md:max-w-md
        "
        >
          <Label htmlFor="admin-list-search">{label}</Label>
          <Input
            id="admin-list-search"
            key={search}
            type="search"
            name="busca"
            defaultValue={search}
            className="min-h-11"
          />
        </div>
        <Button type="submit" className="min-h-11">Buscar</Button>
        {search && (
          <Button variant="outline" className="min-h-11" asChild>
            <Link href={listHref({ ...keep, filtro: filter })} prefetch={false}>Limpar busca</Link>
          </Button>
        )}
      </form>
      {filters.length > 0 && (
        <nav aria-label="Filtros da lista" className="flex flex-wrap gap-2">
          {filters.map((option) => {
            const current = option.value === filter;
            return (
              <Button
                key={option.label}
                variant={current ? "default" : "outline"}
                size="sm"
                className="min-h-11"
                asChild
              >
                <Link
                  href={listHref({ ...keep, busca: search, filtro: option.value })}
                  aria-current={current ? "true" : undefined}
                  prefetch={false}
                  scroll={false}
                >
                  {option.label}
                </Link>
              </Button>
            );
          })}
        </nav>
      )}
      <p className="text-sm text-muted-foreground" role="status">{summary}</p>
    </div>
  );
}
