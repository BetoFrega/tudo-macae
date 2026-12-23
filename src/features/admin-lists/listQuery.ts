import { normalizedWords } from "@tudomacae/text-normalization/normalizedWords";

type SearchParams = Record<string, string | string[] | undefined>;

export interface ListQuery<Filter extends string> {
  /** What the person typed in the search box, or an empty string. */
  search: string;
  filter: Filter | undefined;
}

/** Reads `?busca=&filtro=`; a filter the list does not offer means no filter. */
export function parseListQuery<Filter extends string>(query: SearchParams, filters: readonly Filter[]): ListQuery<Filter> {
  return {
    search: typeof query.busca === "string" ? query.busca.trim() : "",
    filter: filters.find(filter => filter === query.filtro),
  };
}

/** Whether every word of `search` appears in the fields, ignoring accents, case, and punctuation such as a phone mask. */
export function matchesSearch(search: string, fields: readonly (string | undefined)[]): boolean {
  const words = normalizedWords(search);
  const text = fields.map(field => normalizedWords(field ?? "").join(" ")).join(" ");
  return words.every(word => text.includes(word));
}

/** Builds a query string from the values present, in the given order. */
export function listHref(values: Record<string, string | undefined>): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(values)) {
    if (value) params.set(name, value);
  }
  return `?${params.toString()}`;
}
