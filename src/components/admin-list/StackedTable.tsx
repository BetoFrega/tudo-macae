import type { ComponentProps, ReactNode } from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@tudomacae/react-primitives/table";
import { cn } from "@/lib/utils";

/**
 * A table that turns each row into a card when its container is narrow. Changing `display` drops the implicit table
 * semantics in some browsers, so the roles are explicit. Column headers stay readable to assistive technology, and
 * visible only while they hold links.
 */
export function StackedTable({ headerHasLinks = false, className, ...props }: ComponentProps<typeof Table> & { headerHasLinks?: boolean }) {
  return (
    <div className="@container">
      <Table
        role="table"
        className={cn(
          `
            @max-3xl:block
            @max-3xl:[&_tbody]:block
          `,
          headerHasLinks
            ? `
              @max-3xl:[&_th]:h-auto @max-3xl:[&_th]:min-h-11
              @max-3xl:[&_th]:content-center @max-3xl:[&_th]:whitespace-normal
              @max-3xl:[&_thead]:block
              @max-3xl:[&_thead_tr]:flex @max-3xl:[&_thead_tr]:flex-wrap
              @max-3xl:[&_thead_tr]:border-0
            `
            : "@max-3xl:[&_thead]:sr-only",
          className,
        )}
        {...props}
      />
    </div>
  );
}

export function StackedHeader({ children }: { children: ReactNode }) {
  return <TableHeader role="rowgroup"><TableRow role="row">{children}</TableRow></TableHeader>;
}

export function StackedHead(props: ComponentProps<typeof TableHead>) {
  return <TableHead role="columnheader" scope="col" {...props} />;
}

export function StackedBody(props: ComponentProps<typeof TableBody>) {
  return <TableBody role="rowgroup" {...props} />;
}

export function StackedRow({ className, ...props }: ComponentProps<typeof TableRow>) {
  return (
    <TableRow
      role="row"
      className={cn(`
        @max-3xl:mb-4 @max-3xl:block @max-3xl:rounded-lg @max-3xl:border
        @max-3xl:p-2
        @max-3xl:last:border!
      `, className)}
      {...props}
    />
  );
}

/** `label` repeats the column header, which a card no longer shows above the value. */
export function StackedCell({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <TableCell
      role="cell"
      data-label={label}
      className={cn(`
        whitespace-normal
        @max-3xl:grid @max-3xl:grid-cols-[8.5rem_minmax(0,1fr)] @max-3xl:gap-3
        @max-3xl:py-1.5 @max-3xl:wrap-anywhere
        @max-3xl:before:text-muted-foreground
        @max-3xl:before:content-[attr(data-label)]
        @max-2xs:grid-cols-[minmax(0,1fr)]
      `, className)}
    >
      <div className="
        wrap-anywhere
        @3xl:min-w-20
      "
      >
        {children}
      </div>
    </TableCell>
  );
}
