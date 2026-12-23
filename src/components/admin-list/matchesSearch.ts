import { normalizedWords } from "@tudomacae/text-normalization/normalizedWords";

/** Shorter digit runs match too many telephones to narrow a list. */
const minimumPhoneDigits = 3;
const phoneQuery = /^[\d\s()+.-]+$/u;
const digitsOf = (value: string) => value.replace(/\D/gu, "");

/** Every word of the query must appear somewhere in the texts, ignoring case and accents; a query written as a telephone also matches by digits. */
export function matchesSearch(query: string, texts: (string | undefined)[], phones: string[] = []): boolean {
  const digits = digitsOf(query);
  if (phoneQuery.test(query) && digits.length >= minimumPhoneDigits && phones.some(phone => digitsOf(phone).includes(digits))) return true;
  const searchable = normalizedWords(texts.filter(Boolean).join(" ")).join(" ");
  return normalizedWords(query).every(word => searchable.includes(word));
}
