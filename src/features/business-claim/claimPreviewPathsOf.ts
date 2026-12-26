import type { BusinessPublicData } from "@tudomacae/advertiser-identity/business";
import { businessClaimPreviewPath } from "@tudomacae/advertiser-identity/businessPresentation";
import type { SiteSearchResult } from "@tudomacae/site-search/search";

export const businessIdOfPath = (path: string) => path.split("/")[2] ?? "";

/** Where the owner of each result compares the page, by result path. Only Businesses listed now without an owner enter: the search index can be older than a claim. */
export function claimPreviewPathsOf(results: SiteSearchResult[], listed: BusinessPublicData[]): Record<string, string> {
  const claimable = new Map(listed.filter(business => business.isClaimable === true).map(business => [business.id, business]));
  return Object.fromEntries(results.flatMap(({ type, path }) => {
    const business = type === "business" ? claimable.get(businessIdOfPath(path)) : undefined;
    return business ? [[path, `${businessClaimPreviewPath(business)}?origem=site_search`]] : [];
  }));
}
