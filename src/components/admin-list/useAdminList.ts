"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";

const rowsPerPage = 50;

export interface AdminListFilter<T> {
  /** Value of `?filtro=`; the first filter of a list is its default and leaves the URL clean. */
  value: string;
  label: string;
  includes(item: T): boolean;
}

/** Replaces the address without a navigation, so returning from a record or sharing the link keeps the search. */
function writeParameter(name: string, value: string) {
  const url = new URL(window.location.href);
  if (value) url.searchParams.set(name, value);
  else url.searchParams.delete(name);
  window.history.replaceState(null, "", url);
}

/** Search, filter and progressive display of a list the page already loaded whole. */
export function useAdminList<T>({ items, matches, filters }: {
  items: T[];
  matches(item: T, query: string): boolean;
  filters: [AdminListFilter<T>, ...AdminListFilter<T>[]];
}) {
  const parameters = useSearchParams();
  const [query, setQuery] = useState(parameters.get("busca") ?? "");
  const [filterValue, setFilterValue] = useState(parameters.get("filtro"));
  const [limit, setLimit] = useState(rowsPerPage);
  const filter = filters.find(({ value }) => value === filterValue) ?? filters[0];
  const found = items.filter(item => matches(item, query));
  const listed = found.filter(item => filter.includes(item));

  return {
    query,
    filters: filters.map(({ value, label, includes }) => ({ value, label, count: found.filter(includes).length, selected: value === filter.value })),
    total: listed.length,
    visible: listed.slice(0, limit),
    paged: listed.length > rowsPerPage,
    /** Query string values that keep this search when the page builds its own links. */
    parameters: { ...(query ? { busca: query } : {}), ...(filter === filters[0] ? {} : { filtro: filter.value }) },
    search(value: string) {
      setQuery(value);
      setLimit(rowsPerPage);
      writeParameter("busca", value.trim());
    },
    select(value: string) {
      setFilterValue(value);
      setLimit(rowsPerPage);
      writeParameter("filtro", value === filters[0].value ? "" : value);
    },
    showMore: () => setLimit(current => current + rowsPerPage),
  };
}

export type AdminList = Omit<ReturnType<typeof useAdminList>, "visible"> & { visible: unknown[] };
