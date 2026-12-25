import type { ActivityArea } from "@tudomacae/advertiser-identity/model";
import { edgeRequestIdHeader, requestCorrelationId } from "@tudomacae/www-origin-routing/contract";
import { headers } from "next/headers";
import { searchSite } from "@/integrations/site-search/production";

// The visitor waits for this answer; the mural has its own types to offer without it.
const suggestionTimeoutMs = 2_500;
const subcategoryPath = /^\/categoria\/([^/]+)\/[^/]+\/([^/]+)\/[^/]+$/u;

/** Subcategories the site search finds able to solve what the visitor typed; none when it fails, which it records itself. */
export async function suggestTypes(search: string): Promise<ActivityArea[]> {
  const correlationId = requestCorrelationId((await headers()).get(edgeRequestIdHeader));
  const response = await searchSite(search, "subcategory", {
    ...(correlationId ? { correlationId } : {}), route: "/", timeoutMs: suggestionTimeoutMs,
  });
  if (response.outcome !== "results") return [];
  return response.results.flatMap(({ path }) => {
    const [, categoryId, subcategoryId] = subcategoryPath.exec(path) ?? [];
    return categoryId && subcategoryId ? [{ categoryId, subcategoryId }] : [];
  });
}
