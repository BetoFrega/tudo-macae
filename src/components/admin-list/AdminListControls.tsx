"use client";

import { useId, useRef } from "react";
import { Button } from "@tudomacae/react-primitives/button";
import { Input } from "@tudomacae/react-primitives/input";
import { Label } from "@tudomacae/react-primitives/label";
import type { AdminList } from "./useAdminList";

/** Search field, filters and the announced number of results. `noun` is the singular and the plural of what the list holds. */
export function AdminListControls({ list, searchLabel, filterLabel, noun }: {
  list: AdminList;
  searchLabel: string;
  filterLabel: string;
  noun: [singular: string, plural: string];
}) {
  const searchId = useId();
  return (
    <div className="space-y-4">
      <div className="max-w-md space-y-2">
        <Label htmlFor={searchId}>{searchLabel}</Label>
        <Input
          id={searchId}
          type="search"
          className="ph-no-capture"
          autoComplete="off"
          value={list.query}
          onChange={event => list.search(event.target.value)}
        />
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label={filterLabel}>
        {list.filters.map(({ value, label, count, selected }) => (
          <Button
            key={value}
            variant={selected ? "default" : "outline"}
            size="sm"
            className="
              h-auto min-h-8 shrink py-1 wrap-anywhere whitespace-normal
            "
            onClick={() => list.select(value)}
            aria-pressed={selected}
          >
            {`${label} (${count})`}
          </Button>
        ))}
      </div>
      <p className="text-sm text-muted-foreground" role="status">
        {list.total === 0
          ? `Nenhum ${noun[0]} encontrado.`
          : `${list.total} ${list.total === 1 ? `${noun[0]} encontrado` : `${noun[1]} encontrados`}`}
      </p>
    </div>
  );
}

/** Below a list longer than one page: how much of it shows and the button for more. */
export function AdminListMore({ list }: { list: AdminList }) {
  const progress = useRef<HTMLParagraphElement>(null);
  if (!list.paged) return null;
  const remaining = list.total - list.visible.length;
  return (
    <div className="flex flex-wrap items-center gap-4">
      <p ref={progress} tabIndex={-1} className="text-sm text-muted-foreground">
        {`Mostrando ${list.visible.length} de ${list.total}`}
      </p>
      {remaining > 0 && (
        <Button
          variant="outline"
          onClick={() => {
            // The button may leave with the last rows; the count keeps the keyboard's place.
            progress.current?.focus({ preventScroll: true });
            list.showMore();
          }}
        >
          Mostrar mais
        </Button>
      )}
    </div>
  );
}
