import { createSiteSearch, type SiteSearchFilter, type SiteSearchRecord, type SiteSearchResponse } from "@tudomacae/site-search/search";
import { createSiteSearchWorkerProvider } from "@tudomacae/site-search/providers";
import { operationalContext } from "@/lib/operationalContext";

/** The origin the index covers; results elsewhere are discarded. */
const indexedSiteOrigin = "https://www.tudomacae.com.br";
// One deadline covers the filtered search and its unfiltered retry.
const providerTimeoutMs = 15_000;

function severityOf(outcome: SiteSearchRecord["outcome"]) {
  if (outcome === "results" || outcome === "empty") return "INFO";
  return outcome === "quota" ? "WARNING" : "ERROR";
}

/** Records the outcome once, at the boundary that answers the visitor. */
export function searchSite(
  query: string,
  filter: SiteSearchFilter | undefined,
  request: { correlationId?: string; route?: "/" | "/busca"; timeoutMs?: number },
): Promise<SiteSearchResponse> {
  return createSiteSearch({
    siteOrigin: indexedSiteOrigin,
    provider: createSiteSearchWorkerProvider({
      origin: process.env.SITE_SEARCH_URL,
      fetch: (...args) => fetch(...args),
      timeoutMs: request.timeoutMs ?? providerTimeoutMs,
      correlationId: () => request.correlationId,
    }),
    now: () => performance.now(),
    record: (record) => {
      const severity = severityOf(record.outcome);
      const line = JSON.stringify({
        severity,
        event: "site_search",
        ...operationalContext(),
        route: request.route ?? "/busca",
        outcome: record.outcome,
        filter: record.filter,
        resultCount: record.resultCount,
        durationMs: Math.round(record.durationMs),
        ...(record.providerDurationMs === undefined ? {} : { providerDurationMs: Math.round(record.providerDurationMs) }),
        correlationId: request.correlationId,
      });
      if (severity === "INFO") console.info(line);
      else console.error(line);
    },
  }).search(query, filter);
}
