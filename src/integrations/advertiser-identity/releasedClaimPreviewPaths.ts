import type { SiteSearchResponse } from "@tudomacae/site-search/search";
import { businessIdOfPath, claimPreviewPathsOf } from "@/features/business-claim/claimPreviewPathsOf";
import { operationalContext } from "@/lib/operationalContext";
import { getBusinessUseCase } from "@/packages/classifieds-api";
import { businessClaimPreviewVisible } from "./businessClaimVisibility";

/** The invitation to owners is an extra of the search: without the release or the Businesses of the results, the results stand alone. */
export async function releasedClaimPreviewPaths(response: SiteSearchResponse, correlationId: string | undefined): Promise<Record<string, string>> {
  if (response.outcome !== "results" || !response.results.some(result => result.type === "business")) return {};
  if (!await businessClaimPreviewVisible()) return {};
  try {
    const found = response.results.filter(result => result.type === "business");
    // Each result is read by id: the catalogue read allows 30 s, and the results wait for this.
    const businesses = await Promise.all(found.map(result => getBusinessUseCase({ id: businessIdOfPath(result.path) })));
    return claimPreviewPathsOf(found, businesses.filter(business => business !== null));
  }
  catch (error) {
    console.error(JSON.stringify({
      severity: "ERROR",
      event: "site_search_claim_invitation",
      ...operationalContext(),
      route: "/busca",
      outcome: "omitted",
      failure: error instanceof Error ? error.name : "unknown",
      ...(correlationId ? { correlationId } : {}),
    }));
    return {};
  }
}
