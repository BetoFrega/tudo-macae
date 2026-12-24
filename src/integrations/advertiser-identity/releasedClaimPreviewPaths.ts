import type { SiteSearchResponse } from "@tudomacae/site-search/search";
import { claimPreviewPathsOf } from "@/features/business-claim/claimPreviewPathsOf";
import { operationalContext } from "@/lib/operationalContext";
import { listSitemapBusinessesUseCase } from "@/packages/classifieds-api";
import { businessClaimPreviewVisible } from "./businessClaimVisibility";

/** The invitation to owners is an extra of the search: without the release or the list of Businesses, the results stand alone. */
export async function releasedClaimPreviewPaths(response: SiteSearchResponse, correlationId: string | undefined): Promise<Record<string, string>> {
  if (response.outcome !== "results" || !response.results.some(result => result.type === "business")) return {};
  if (!await businessClaimPreviewVisible()) return {};
  try {
    return claimPreviewPathsOf(response.results, await listSitemapBusinessesUseCase());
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
