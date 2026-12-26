import type { BusinessPublicData } from "@tudomacae/advertiser-identity/business";
import { normalizedWords } from "@tudomacae/text-normalization/normalizedWords";

const resultLimit = 20;
const connectors = ["a", "as", "o", "os", "e", "de", "da", "das", "do", "dos", "em", "na", "no"];
const companyTypes = ["ltda", "me", "mei", "epp", "eireli"];
const indistinctWords = new Set([...connectors, ...companyTypes]);

/** Connectors and company types say nothing about which Business it is, unless the name has nothing else. */
function distinctiveWords(name: string) {
  const words = [...new Set(normalizedWords(name))];
  const distinctive = words.filter(word => !indistinctWords.has(word));
  return distinctive.length ? distinctive : words;
}

/** How many of the words start somewhere in the title, whichever of the two was written with the words joined ("Petshop", "Pet Shop"). */
function countMatches(words: string[], title: string) {
  const titleWords = normalizedWords(title);
  const starts = titleWords.map((_, index) => titleWords.slice(index).join(""));
  const isStart = (text: string) => starts.some(start => start.startsWith(text));
  return isStart(words.join("")) ? words.length : words.filter(isStart).length;
}

/** The Businesses without an owner whose name starts more than half of the typed words, the closest first: a title with fewer words left over is closer. */
export function matchClaimableBusinesses(businesses: BusinessPublicData[], name: string): { businesses: BusinessPublicData[]; hasMore: boolean } {
  const words = distinctiveWords(name);
  if (!words.length) return { businesses: [], hasMore: false };
  const found = businesses
    .filter(business => business.isClaimable === true)
    .map(business => ({ business, matches: countMatches(words, business.title), titleLength: distinctiveWords(business.title).length }))
    .filter(({ matches }) => matches > words.length / 2)
    .sort((left, right) => right.matches - left.matches || left.titleLength - right.titleLength || left.business.title.localeCompare(right.business.title, "pt-BR"))
    .map(({ business }) => business);
  return { businesses: found.slice(0, resultLimit), hasMore: found.length > resultLimit };
}
