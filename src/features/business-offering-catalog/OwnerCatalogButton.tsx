import Link from "next/link";
import { Button } from "@tudomacae/react-primitives/button";
import type { OwnerCatalog } from "./ownerCatalog";

function label({ items }: OwnerCatalog) {
  if (items === undefined) return "Catálogo";
  if (items === 0) return "Montar catálogo";
  return `Catálogo (${items} ${items === 1 ? "item" : "itens"})`;
}

export function OwnerCatalogButton({ catalog, title }: { catalog: OwnerCatalog | undefined; title: string }) {
  if (!catalog) return null;
  return (
    <Button
      asChild
      variant="outline"
      className="h-auto min-h-11 w-full py-2 whitespace-normal"
    >
      <Link href={catalog.href} aria-label={`${label(catalog)}: ${title}`}>{label(catalog)}</Link>
    </Button>
  );
}
