import { cacheLife, cacheTag } from "next/cache";
import { activityAreaCivilDate, listBusinessesUseCase } from "@/packages/classifieds-api";
import { businessCatalogTaxonomyTag } from "@/features/advertiser-profile/actions/activityAreas";

type BusinessCatalogInput = Parameters<typeof listBusinessesUseCase>[0];
export type BusinessCatalogPage = Awaited<ReturnType<typeof listBusinessesUseCase>>;

/**
 * The Worker scans every candidate to sort a page in the day's rotation, so each uncached read costs one D1
 * query per 24 Businesses. A first page has no cursor to carry the rotation date, so the civil date joins
 * the cache key; dropping it serves yesterday's order until the entry expires.
 */
export function listBusinessCatalogPage(input: BusinessCatalogInput): Promise<BusinessCatalogPage> {
  return cachedBusinessCatalogPage(input, input.cursor ? undefined : activityAreaCivilDate(Date.now()));
}

async function cachedBusinessCatalogPage(
  input: BusinessCatalogInput,
  _civilDate: string | undefined,
): Promise<BusinessCatalogPage> {
  "use cache";

  // Profile writes expire the taxonomy tag and category edits expire "categories"; claims expire neither,
  // so "minutes" bounds how long a new owner waits for the reorder.
  cacheLife("minutes");
  cacheTag("categories", businessCatalogTaxonomyTag);
  return listBusinessesUseCase(input);
}
