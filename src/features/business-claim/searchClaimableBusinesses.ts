import type { BusinessPublicData } from "@tudomacae/advertiser-identity/business";
import { normalizedWords } from "@tudomacae/text-normalization/normalizedWords";
import { listSitemapBusinessesUseCase } from "@/packages/classifieds-api";

const resultLimit = 20;
const connectors = new Set(["a", "as", "o", "os", "e", "de", "da", "das", "do", "dos", "em", "na", "no"]);

/** Connectors say nothing about which Business it is, unless nothing else was typed. */
function searchedWords(name: string) {
  const words = [...new Set(normalizedWords(name))];
  const distinctive = words.filter(word => !connectors.has(word));
  return distinctive.length ? distinctive : words;
}

/** Listed Businesses without an owner whose name starts more than half of the typed words, the closest first. */
export async function searchClaimableBusinesses(name: string): Promise<BusinessPublicData[]> {
  const words = searchedWords(name);
  if (!words.length) return [];
  return (await listSitemapBusinessesUseCase())
    .filter(business => business.isClaimable === true)
    .map((business) => {
      const titleWords = normalizedWords(business.title);
      return { business, matches: words.filter(word => titleWords.some(titleWord => titleWord.startsWith(word))).length };
    })
    .filter(({ matches }) => matches > words.length / 2)
    .sort((left, right) => right.matches - left.matches || left.business.title.localeCompare(right.business.title, "pt-BR"))
    .slice(0, resultLimit)
    .map(({ business }) => business);
}
