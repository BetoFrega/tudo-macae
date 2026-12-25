import {
  arrangeBusinessMural,
  findInMural,
  muralLine,
  muralType,
  muralTypes,
  nearbyBusinessTypes,
  toMuralEntries,
  type BusinessType,
  type MuralEntry,
  type MuralSelection,
} from "@tudomacae/advertiser-identity/businessMural";
import { cacheLife, cacheTag } from "next/cache";
import { businessCatalogTaxonomyTag } from "@/features/advertiser-profile/actions/activityAreas";
import { suggestType } from "./suggestType";
import { firstPage, readMuralDay, readMuralSize, type SearchParameters } from "./muralSelection";
import { getCategories } from "@/features/categories/actions/getCategories";
import { activityAreaCivilDate, listSitemapBusinessesUseCase } from "@/packages/classifieds-api";

/** The site's own page is the only one the mural leaves out. */
const tudoMacaeBusinessId = "owner-7de958ddd7af4ebbcac0ea668d543c88a50c6513abe65ab288e66c2d7a423c2a";

export interface MuralPlate {
  id: string;
  title: string;
  line: string;
  type?: BusinessType;
}

export interface MuralView {
  total: number;
  /** The day that drew the order. */
  day: string;
  plates: MuralPlate[];
}

async function loadEntries(civilDate: string): Promise<MuralEntry[]> {
  const [businesses, categories] = await Promise.all([listSitemapBusinessesUseCase(), getCategories()]);
  const listed = businesses.filter(business => business.id !== tudoMacaeBusinessId);
  return toMuralEntries(arrangeBusinessMural(listed, civilDate), categories);
}

/** Expires with the catalog, so a hidden or removed Business leaves both at the same time. */
function expireWithCatalog() {
  cacheLife("minutes");
  cacheTag("categories", businessCatalogTaxonomyTag);
}

async function cachedEntries(civilDate: string): Promise<MuralEntry[]> {
  "use cache";
  expireWithCatalog();
  return loadEntries(civilDate);
}

function view(entries: MuralEntry[], selection: MuralSelection, size: number, day: string): MuralView {
  const found = findInMural(entries, selection);
  return {
    total: found.length,
    day,
    plates: found.slice(0, size).map((entry) => {
      const type = muralType(entry, selection);
      return { id: entry.id, title: entry.title, line: muralLine(entry), ...(type ? { type } : {}) };
    }),
  };
}

async function cachedFirstPage(selection: MuralSelection, civilDate: string): Promise<MuralView> {
  "use cache";
  expireWithCatalog();
  return view(await loadEntries(civilDate), selection, firstPage, civilDate);
}

/** Most visits need only the first plates, so they skip the whole mural. Typed searches and sizes never become cache keys. */
export async function readMural(selection: MuralSelection, parameters: SearchParameters): Promise<MuralView> {
  const today = activityAreaCivilDate(Date.now());
  const size = readMuralSize(parameters);
  const day = size > firstPage ? readMuralDay(parameters, today) : today;
  return selection.search || size > firstPage
    ? view(await cachedEntries(day), selection, size, day)
    : cachedFirstPage(selection, day);
}

export async function readNearbyTypes(selection: MuralSelection) {
  const entries = await cachedEntries(activityAreaCivilDate(Date.now()));
  const suggested = selection.search ? await suggestType(selection.search, muralTypes(entries)) : undefined;
  return nearbyBusinessTypes(entries, selection, suggested);
}
