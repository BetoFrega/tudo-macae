import type { BusinessPublicData } from "@tudomacae/advertiser-identity/business";
import { normalizedWords } from "@tudomacae/text-normalization/normalizedWords";

const resultLimit = 20;
const connectors = new Set(["a", "as", "o", "os", "e", "de", "da", "das", "do", "dos", "em", "na", "no"]);

/** Connectors say nothing about which Business it is, unless the name has nothing else. */
function distinctiveWords(name: string) {
  const words = [...new Set(normalizedWords(name))];
  const distinctive = words.filter(word => !connectors.has(word));
  return distinctive.length ? distinctive : words;
}

/** The Businesses without an owner whose name starts more than half of the typed words, the closest first: a title with fewer words left over is closer. */
export function matchClaimableBusinesses(businesses: BusinessPublicData[], name: string): { businesses: BusinessPublicData[]; hasMore: boolean } {
  const words = distinctiveWords(name);
  if (!words.length) return { businesses: [], hasMore: false };
  const found = businesses
    .filter(business => business.isClaimable === true)
    .map((business) => {
      const titleWords = normalizedWords(business.title);
      return { business, matches: words.filter(word => titleWords.some(titleWord => titleWord.startsWith(word))).length, titleLength: distinctiveWords(business.title).length };
    })
    .filter(({ matches }) => matches > words.length / 2)
    .sort((left, right) => right.matches - left.matches || left.titleLength - right.titleLength || left.business.title.localeCompare(right.business.title, "pt-BR"))
    .map(({ business }) => business);
  return { businesses: found.slice(0, resultLimit), hasMore: found.length > resultLimit };
}
