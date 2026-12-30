import { normalizedWords } from "@tudomacae/text-normalization/normalizedWords";

export interface SearchableBusinessType {
  id: string;
  name: string;
  otherNames?: string[];
}

const maximumSuggestions = 3;
const maximumResults = 8;

/** Folds the regular plural, so "bolos" meets "bolo". Irregular ones need their own other name. */
const singular = (word: string) => word.length > 3 && word.endsWith("s") ? word.slice(0, -1) : word;
const words = (text: string) => normalizedWords(text).map(singular);
const terms = (type: SearchableBusinessType) => [type.name, ...type.otherNames ?? []].map(words).filter(term => term.length > 0);

/** Types with a name or other name in which every typed word starts some word. */
export function searchBusinessTypes<T extends SearchableBusinessType>(types: T[], query: string): T[] {
  const typed = words(query);
  if (typed.join("").length < 2) return [];
  return types
    .filter(type => terms(type).some(term => typed.every(part => term.some(word => word.startsWith(part)))))
    .slice(0, maximumResults);
}

/** Types with a name or other name whose words all appear in the text; the longest such name ranks first. */
export function suggestBusinessTypes<T extends SearchableBusinessType>(types: T[], text: string): T[] {
  const written = new Set(words(text));
  return types
    .map(type => ({ type, length: Math.max(0, ...terms(type).filter(term => term.every(word => written.has(word))).map(term => term.join("").length)) }))
    .filter(match => match.length > 0)
    .sort((left, right) => right.length - left.length)
    .slice(0, maximumSuggestions)
    .map(match => match.type);
}
