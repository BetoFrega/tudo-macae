import type { MuralSelection } from "@tudomacae/advertiser-identity/businessMural";
import type { Category } from "@tudomacae/categories/model";
import { normalizeSiteSearchQuery } from "@tudomacae/site-search/search";
import { resolveCatalogSelection } from "../businessCatalogSelection";

/** With the two rows of the "Aqui cabe o seu" tile, the first page fills whole rows of two and three columns; each step keeps them full. */
export const firstPage = 10;
const step = 24;

/** How long an address keeps the order of the day its list began. */
const keptDays = 7;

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
  return firstPage + Math.ceil((requested - firstPage) / step) * step;
}

const nextMuralSize = (size: number) => size + step;

/** The day whose order a longer list continues; other values fall back to today, which also bounds the cached orders. */
export function readMuralDay(parameters: SearchParameters, today: string): string {
  const requested = single(parameters.dia) ?? "";
  const age = (Date.parse(today) - Date.parse(requested)) / 86_400_000;
  return /^\d{4}-\d{2}-\d{2}$/u.test(requested) && age > 0 && age <= keptDays ? requested : today;
}

/** The address of a longer list. The day keeps the plates already seen in place after midnight. */
export function longerMuralHref(selection: MuralSelection, size: number, day: string): string {
  const parameters = new URLSearchParams({ mostrar: String(nextMuralSize(size)), dia: day });
  const href = muralHref(selection);
  return `${href}${href.includes("?") ? "&" : "?"}${parameters.toString()}`;
}

/** Analytics drops `busca` from every URL it reports. */
export function muralHref({ search, categoryId, subcategoryId }: MuralSelection): string {
  const parameters = new URLSearchParams();
  if (search) parameters.set("busca", search);
  if (categoryId) parameters.set("categoria", categoryId);
  if (subcategoryId) parameters.set("subcategoria", subcategoryId);
  const query = parameters.toString();
  return query ? `/?${query}` : "/";
}
