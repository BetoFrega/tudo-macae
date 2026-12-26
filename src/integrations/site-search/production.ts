import { createSiteSearch, type SiteSearchFilter, type SiteSearchRecord, type SiteSearchResponse } from "@tudomacae/site-search/search";
import { askBusinessType, createSiteSearchWorkerProvider } from "@tudomacae/site-search/providers";
import { operationalContext } from "@/lib/operationalContext";

/** The origin the index covers; results elsewhere are discarded. */
const indexedSiteOrigin = "https://www.tudomacae.com.br";
// One deadline covers the filtered search and its unfiltered retry.
const providerTimeoutMs = 15_000;
// The visitor waits for this answer; the mural has its own types to offer without it.
const businessTypeTimeoutMs = 2_500;

function severityOf(outcome: SiteSearchRecord["outcome"]) {
  if (outcome === "results" || outcome === "empty") return "INFO";
  return outcome === "quota" ? "WARNING" : "ERROR";
}

interface SearchRequest {
  correlationId?: string;
}

function workerDependencies(request: SearchRequest, timeoutMs: number) {
  return {
    origin: process.env.SITE_SEARCH_URL,
    fetch: (...args: Parameters<typeof fetch>) => fetch(...args),
    timeoutMs,
    correlationId: () => request.correlationId,
  };
}

/** Records the outcome once, at the boundary that answers the visitor. */
function logSiteSearch(
  record: Omit<SiteSearchRecord, "filter"> & { filter: SiteSearchRecord["filter"] | "business-type" },
  route: "/" | "/busca" | "/crie-sua-pagina/publicar",
  { correlationId }: SearchRequest,
) {
  const severity = severityOf(record.outcome);
  const line = JSON.stringify({
    severity,
    event: "site_search",
    ...operationalContext(),
    route,
    outcome: record.outcome,
    filter: record.filter,
    resultCount: record.resultCount,
    durationMs: Math.round(record.durationMs),
    ...(record.providerDurationMs === undefined ? {} : { providerDurationMs: Math.round(record.providerDurationMs) }),
    correlationId,
  });
  if (severity === "INFO") console.info(line);
  else console.error(line);
}

export function searchSite(query: string, filter: SiteSearchFilter | undefined, request: SearchRequest): Promise<SiteSearchResponse> {
  return createSiteSearch({
    siteOrigin: indexedSiteOrigin,
    provider: createSiteSearchWorkerProvider(workerDependencies(request, providerTimeoutMs)),
    now: () => performance.now(),
    record: record => logSiteSearch(record, "/busca", request),
  }).search(query, filter);
}

/** The id of the type whose Businesses solve the need; none also when the Worker fails, which it records. */
export async function findBusinessType(
  need: string,
  types: ReadonlyArray<{ id: string; name: string }>,
  request: SearchRequest,
  route: "/" | "/crie-sua-pagina/publicar" = "/",
): Promise<string | undefined> {
  const startedAt = performance.now();
  const reply = await askBusinessType(workerDependencies(request, businessTypeTimeoutMs), need, types);
  const type = reply.status === "ok" ? reply.type : undefined;
  logSiteSearch({
    outcome: reply.status === "ok" ? (type === undefined ? "empty" : "results") : reply.status,
    filter: "business-type",
    resultCount: type === undefined ? 0 : 1,
    durationMs: performance.now() - startedAt,
    ...(reply.status === "ok" && reply.providerDurationMs !== undefined ? { providerDurationMs: reply.providerDurationMs } : {}),
  }, route, request);
  return type;
}
