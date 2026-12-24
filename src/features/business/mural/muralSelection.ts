import type { MuralSelection } from "@tudomacae/advertiser-identity/businessMural";
import type { Category } from "@tudomacae/categories/model";
import { normalizeSiteSearchQuery } from "@tudomacae/site-search/search";
import { resolveCatalogSelection } from "../businessCatalogSelection";

/** With the two rows of the "Aqui cabe o seu" tile, the first page fills whole rows of two and three columns; each step keeps them full. */
export const firstPage = 10;
const step = 24;

export type SearchParameters = Record<string, string | string[] | undefined>;

const single = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;

/** What the address asks for, before checking that the types exist. */
export function requestedSelection(parameters: SearchParameters): MuralSelection {
  const search = normalizeSiteSearchQuery(parameters.busca);
  const categoryId = single(parameters.categoria);
  const subcategoryId = single(parameters.subcategoria);
  return { ...(search ? { search } : {}), ...(categoryId ? { categoryId } : {}), ...(subcategoryId ? { subcategoryId } : {}) };
}

export function readMuralSelection(parameters: SearchParameters, categories: Category[]): MuralSelection {
  const { search, categoryId, subcategoryId } = requestedSelection(parameters);
  const { category, subcategory } = resolveCatalogSelection(categories, categoryId, subcategoryId);
  return {
    ...(search ? { search } : {}),
    ...(category ? { categoryId: category.id } : {}),
    ...(subcategory ? { subcategoryId: subcategory.id } : {}),
  };
}

/** Rounds up to a whole page, which keeps the rows full. */
export function readMuralSize(parameters: SearchParameters): number {
  const requested = Number(single(parameters.mostrar));
  if (!Number.isFinite(requested) || requested <= firstPage) return firstPage;
  return firstPage + Math.ceil((Math.min(requested, 5_000) - firstPage) / step) * step;
}

export const nextMuralSize = (size: number) => size + step;

/** Analytics drops `busca` from every URL it reports. */
export function muralHref({ search, categoryId, subcategoryId }: MuralSelection, size = firstPage): string {
  const parameters = new URLSearchParams();
  if (search) parameters.set("busca", search);
  if (categoryId) parameters.set("categoria", categoryId);
  if (subcategoryId) parameters.set("subcategoria", subcategoryId);
  if (size > firstPage) parameters.set("mostrar", String(size));
  const query = parameters.toString();
  return query ? `/?${query}` : "/";
}
