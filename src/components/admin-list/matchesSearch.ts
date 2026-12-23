import { normalizedWords } from "@tudomacae/text-normalization/normalizedWords";

/** Shorter digit runs match too many telephones to narrow a list. */
const minimumPhoneDigits = 3;
const phoneQuery = /^[\d\s()+.-]+$/u;
/** Contacts are stored as area code and number: at most 11 digits, without the country code. */
const withoutCountryCode = (digits: string) => digits.length > 11 && digits.startsWith("55") ? digits.slice(2) : digits;
const digitsOf = (value: string) => value.replace(/\D/gu, "");

/** Every word of the query must appear somewhere in the texts, ignoring case and accents; a query written as a telephone also matches by digits. */
export function matchesSearch(query: string, texts: (string | undefined)[], phones: string[] = []): boolean {
  const digits = withoutCountryCode(digitsOf(query));
  if (phoneQuery.test(query) && digits.length >= minimumPhoneDigits && phones.some(phone => digitsOf(phone).includes(digits))) return true;
  const searchable = normalizedWords(texts.filter(Boolean).join(" ")).join(" ");
  return normalizedWords(query).every(word => searchable.includes(word));
}
