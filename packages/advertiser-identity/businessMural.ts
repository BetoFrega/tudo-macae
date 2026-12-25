import { normalizedWords } from "@tudomacae/text-normalization/normalizedWords";
import type { BusinessPublicData } from "./business";
import { businessMetadataDescription } from "./businessPresentation";
import { deterministicRotationScore } from "./lib/deterministicRotation";
import type { ActivityArea } from "./model";
import { resolveBusinessActivities } from "./resolveBusinessActivities";
import type { BusinessCategory } from "./taxonomy";

export interface BusinessType extends ActivityArea {
  name: string;
  categoryName: string;
}

export interface MuralEntry {
  id: string;
  title: string;
  description: string;
  types: BusinessType[];
}

export interface MuralSelection {
  search?: string;
  categoryId?: string;
  subcategoryId?: string;
}

export interface NearbyBusinessType extends BusinessType {
  /** Up to two Businesses of the type, so a visitor can tell whether it does what they need. */
  examples: string[];
}

const typeKey = (area: ActivityArea) => `${area.categoryId}:${area.subcategoryId}`;

/**
 * Businesses with a WhatsApp contact come first. Inside each group, a round takes one
 * Business per Subcategory, counting only its first Activity Area, and the civil date
 * draws the order. Unlike the catalog, a complete page has no priority here.
 */
export function arrangeBusinessMural(businesses: BusinessPublicData[], civilDate: string): BusinessPublicData[] {
  const drawn = businesses
    .map(business => ({
      business,
      group: business.contacts?.some(contact => contact.isWhatsapp) ? 0 : 1,
      score: deterministicRotationScore(`${civilDate}:${business.id}`),
    }))
    .sort((left, right) => left.score - right.score || left.business.id.localeCompare(right.business.id));
  const taken = new Map<string, number>();
  return drawn
    .map((candidate) => {
      const [firstArea] = candidate.business.activityAreas;
      const turn = `${candidate.group}:${firstArea ? typeKey(firstArea) : ""}`;
      const round = taken.get(turn) ?? 0;
      taken.set(turn, round + 1);
      return { ...candidate, round };
    })
    // The sort is stable, so each round keeps the day's draw.
    .sort((left, right) => left.group - right.group || left.round - right.round)
    .map(({ business }) => business);
}

/** What the mural shows and searches; contacts stay out. */
export function toMuralEntries(businesses: BusinessPublicData[], categories: BusinessCategory[]): MuralEntry[] {
  return businesses.map(business => ({
    id: business.id,
    title: business.title,
    description: business.description ?? "",
    types: resolveBusinessActivities(business.activityAreas, categories).map(activity => ({
      categoryId: activity.categoryId,
      subcategoryId: activity.subcategoryId,
      name: activity.subcategoryName,
      categoryName: activity.categoryName,
    })),
  }));
}

/** One line for the plate; empty when the Business has no description. */
export function muralLine(entry: MuralEntry): string {
  return entry.description.trim() ? businessMetadataDescription(entry) : "";
}

// Every Business is in Macaé, so the city's name narrows nothing.
const ignoredWords = new Set(["a", "o", "e", "de", "da", "do", "das", "dos", "em", "no", "na", "nos", "nas", "por", "um", "uma", "para", "com", "macae"]);
const singular = (word: string) => word.length > 3 ? word.replace(/s$/u, "") : word;

const relevantTerms = (search: string) => normalizedWords(search).filter(word => !ignoredWords.has(word)).map(singular);

function searchTerms(search: string): string[] {
  const relevant = relevantTerms(search);
  return relevant.length > 0 ? relevant : normalizedWords(search).map(singular);
}

function hasTerms(texts: string[], terms: string[]): boolean {
  const words = normalizedWords(texts.join(" "));
  return terms.every(term => words.some(word => word.startsWith(term)));
}

const typeTexts = (type: BusinessType) => [type.name, type.categoryName];
const answersSearch = (entry: MuralEntry, terms: string[]) =>
  hasTerms([entry.title, entry.description, ...entry.types.flatMap(typeTexts)], terms);

const hasType = (type: BusinessType, { categoryId, subcategoryId }: MuralSelection) =>
  (!categoryId || type.categoryId === categoryId) && (!subcategoryId || type.subcategoryId === subcategoryId);

/** Keeps the mural's order. */
export function findInMural(entries: MuralEntry[], selection: MuralSelection): MuralEntry[] {
  const inType = entries.filter(entry => entry.types.some(type => hasType(type, selection)));
  if (!selection.search) return inType;
  const terms = searchTerms(selection.search);
  return terms.length > 0 ? inType.filter(entry => answersSearch(entry, terms)) : [];
}

/** The type that explains why the Business is in this selection. */
export function muralType(entry: MuralEntry, selection: MuralSelection): BusinessType | undefined {
  return entry.types.find(type => hasType(type, selection));
}

const nearbyTypeLimit = 4;

function presentTypes(entries: MuralEntry[]) {
  const present = new Map<string, NearbyBusinessType & { size: number }>();
  for (const entry of entries) {
    for (const type of entry.types) {
      const known = present.get(typeKey(type)) ?? { ...type, examples: [], size: 0 };
      known.size += 1;
      if (known.examples.length < 2) known.examples.push(entry.title);
      present.set(typeKey(type), known);
    }
  }
  return present;
}

/** Every type with a Business in the mural, in an order that does not follow the day's draw. */
export function muralTypes(entries: MuralEntry[]): BusinessType[] {
  return [...presentTypes(entries).values()]
    .map(({ categoryId, subcategoryId, name, categoryName }) => ({ categoryId, subcategoryId, name, categoryName }))
    .sort((left, right) => left.name.localeCompare(right.name, "pt-BR") || typeKey(left).localeCompare(typeKey(right)));
}

/**
 * The types of a Business that explain why its text answers the search: the ones the terms
 * name, or its only type. With several and none named, the text does not say which one it is.
 */
function answeringTypes(entry: MuralEntry, terms: string[]): BusinessType[] {
  const named = entry.types.filter(type => hasTerms(typeTexts(type), terms));
  return named.length > 0 || entry.types.length > 1 ? named : entry.types;
}

/**
 * Ways out of a selection without results, closest first: types that answer the search
 * outside the filter, then the `suggested` one. With neither, the types with most
 * Businesses in the category, or in the whole mural, and `related` is false.
 */
export function nearbyBusinessTypes(
  entries: MuralEntry[],
  selection: MuralSelection,
  suggested?: ActivityArea,
): { related: boolean; types: NearbyBusinessType[] } {
  const present = presentTypes(entries);
  const terms = relevantTerms(selection.search ?? "");
  const answers = terms.length > 0 ? entries.filter(entry => answersSearch(entry, terms)) : [];
  const related = new Set([...answers.flatMap(entry => answeringTypes(entry, terms)), ...(suggested ? [suggested] : [])].map(typeKey));
  const close = [...related].flatMap(key => present.get(key) ?? []);
  const bySize = [...present.values()].sort((left, right) => right.size - left.size);
  const inCategory = bySize.filter(type => type.categoryId === selection.categoryId);
  const fallback = inCategory.length > 0 ? inCategory : bySize;
  const types = (close.length > 0 ? close : fallback)
    .slice(0, nearbyTypeLimit)
    .map(({ size: _size, ...type }) => type);
  return { related: close.length > 0, types };
}
