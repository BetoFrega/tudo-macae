"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const rowsPerPage = 50;

export interface AdminListFilter<T> {
  /** Value of `?filtro=`; the first filter of a list is its default and leaves the URL clean. */
  value: string;
  label: string;
  includes(item: T): boolean;
  /** Offers the filter only once some item answers yes; without it the filter is always offered. The default filter never has it. */
  appearsWith?(item: T): boolean;
}

/** Replaces the address without a navigation, so returning from a record or sharing the link keeps the search. */
function writeParameter(name: string, value: string) {
  const url = new URL(window.location.href);
  if (value) url.searchParams.set(name, value);
  else url.searchParams.delete(name);
  window.history.replaceState(null, "", url);
}

const addressOf = (parameters: URLSearchParams) => ({ busca: parameters.get("busca") ?? "", filtro: parameters.get("filtro") ?? "" });

/** Search, filter and progressive display of a list the page already loaded whole. */
export function useAdminList<T>({ items, matches, filters }: {
  items: T[];
  matches(item: T, query: string): boolean;
  filters: [AdminListFilter<T>, ...AdminListFilter<T>[]];
}) {
  const parameters = useSearchParams();
  const known = useRef(addressOf(parameters));
  const [query, setQuery] = useState(parameters.get("busca") ?? "");
  const [filterValue, setFilterValue] = useState(parameters.get("filtro") ?? "");
  const [limit, setLimit] = useState(rowsPerPage);

  // The page stays mounted while hidden, so a link can bring it back with another search. The real address is compared
  // because `parameters` arrives late: following it would undo what was typed in the meantime.
  useEffect(() => {
    const address = addressOf(new URLSearchParams(window.location.search));
    if (address.busca === known.current.busca && address.filtro === known.current.filtro) return;
    known.current = address;
    setQuery(address.busca);
    setFilterValue(address.filtro);
    setLimit(rowsPerPage);
  }, [parameters]);

  function write(name: "busca" | "filtro", value: string) {
    known.current = { ...known.current, [name]: value };
    writeParameter(name, value);
  }

  const offered = filters.filter(({ appearsWith }) => !appearsWith || items.some(appearsWith));
  const filter = offered.find(({ value }) => value === filterValue) ?? filters[0];
  const found = items.filter(item => matches(item, query));
  const listed = found.filter(item => filter.includes(item));

  return {
    query,
    filters: offered.map(({ value, label, includes }) => ({ value, label, count: found.filter(includes).length, selected: value === filter.value })),
    total: listed.length,
    visible: listed.slice(0, limit),
    paged: listed.length > rowsPerPage,
    /** Query string values that keep this search when the page builds its own links. */
    parameters: { ...(query ? { busca: query } : {}), ...(filter === filters[0] ? {} : { filtro: filter.value }) },
    search(value: string) {
      setQuery(value);
      setLimit(rowsPerPage);
      write("busca", value.trim());
    },
    select(value: string) {
      setFilterValue(value);
      setLimit(rowsPerPage);
      write("filtro", value === filters[0].value ? "" : value);
    },
    showMore: () => setLimit(current => current + rowsPerPage),
  };
}

export type AdminList = Omit<ReturnType<typeof useAdminList>, "visible"> & { visible: unknown[] };
