import { chooseBusinessType, readBusinessTypeRequest } from "./businessTypes";
import { hybridSearch } from "./hybridSearch";
import { embeddingModel, ownIndexBindings } from "./ownIndex";

const maximumQueryLength = 200;

type Outcome = "results" | "empty" | "quota" | "provider-error" | "invalid-request";

function json(status: number, value: unknown) {
  return Response.json(value, { status, headers: { "cache-control": "private, no-store" } });
}

// Mirrors SiteSearchResultType, stored as each document's `type`.
const resultTypes = new Set(["business", "ad", "category", "subcategory", "article", "editorial-section", "topic", "page"]);

async function readRequest(request: Request) {
  try {
    const body = await request.json() as { query?: unknown; types?: unknown };
    if (typeof body.query !== "string") return undefined;
    const query = body.query.replace(/\s+/gu, " ").trim();
    if (!query || query.length > maximumQueryLength) return undefined;
    if (body.types === undefined) return { query };
    if (!Array.isArray(body.types) || !body.types.length
      || !body.types.every(type => typeof type === "string" && resultTypes.has(type))) return undefined;
    return { query, types: body.types as string[] };
  }
  catch { return undefined; }
}

/** Workers AI reports an exhausted allowance as an error, without a stable code. */
function isQuotaFailure(error: unknown) {
  return error instanceof Error && /quota|rate.?limit|too many requests|\b429\b|neurons/iu.test(error.message);
}

type Route = "/search" | "/business-type";

// One event per answered search: outcome, sizes and latency, never the query, keys or text.
function logSearch(request: Request, env: Env, fields: { route: Route; outcome: Outcome; status: number; chunkCount?: number; durationMs?: number; errorName?: string }) {
  const correlationId = request.headers.get("x-request-id");
  const line = JSON.stringify({
    event: "site_search_worker", service: "cloudflare-worker", environment: "production",
    release: env.WORKER_VERSION?.id ?? "unknown",
    statusClass: `${Math.floor(fields.status / 100)}xx`, ...fields,
    ...(correlationId && /^[a-zA-Z0-9_-]{1,128}$/u.test(correlationId) ? { correlationId } : {}),
  });
  if (fields.status >= 500 || fields.outcome === "quota") console.error(line);
  else console.log(line);
}

function invalidRequest(request: Request, env: Env, route: Route) {
  logSearch(request, env, { route, outcome: "invalid-request", status: 400 });
  return json(400, { error: "invalid_query" });
}

/** Runs one operation of `route` and answers its value, or 429 for an exhausted allowance and 502 for any other failure. */
async function answer<Value extends object>(
  { request, env, route, now }: { request: Request; env: Env; route: Route; now: () => number },
  operation: () => Promise<{ value: Value; chunkCount: number }>,
) {
  const startedAt = now();
  try {
    const { value, chunkCount } = await operation();
    const durationMs = Math.round(now() - startedAt);
    logSearch(request, env, { route, outcome: chunkCount ? "results" : "empty", status: 200, chunkCount, durationMs });
    return json(200, { ...value, durationMs });
  }
  catch (error) {
    const durationMs = Math.round(now() - startedAt);
    if (isQuotaFailure(error)) {
      logSearch(request, env, { route, outcome: "quota", status: 429, durationMs });
      return json(429, { error: "quota" });
    }
    logSearch(request, env, { route, outcome: "provider-error", status: 502, durationMs, errorName: error instanceof Error ? error.name : "unknown" });
    return json(502, { error: "provider" });
  }
}

type SearchRequest = NonNullable<Awaited<ReturnType<typeof readRequest>>>;

// Result keys are page URLs on the canonical origin; the web app presents their paths.
const siteOrigin = "https://www.tudomacae.com.br";

function searchOwnIndex(env: Env, searchRequest: SearchRequest) {
  const bindings = ownIndexBindings(env);
  if (!bindings) throw new Error("own index not bound");
  return hybridSearch({ db: bindings.db, vectors: bindings.vectors, async embedQuery(query) {
    const { data } = await bindings.ai.run(embeddingModel, { queries: [query] }) as { data: number[][] };
    return data[0]!;
  } }, searchRequest, siteOrigin);
}

/**
 * Answers every public HTTP request with 401: only the `WebRenderer` service binding in
 * `entry.ts` searches, so the workers.dev URL has no legitimate caller.
 */
export function createPublicSiteSearchWorker() {
  let lastAuthorizationSignalAt = -Infinity;
  // Unauthenticated traffic cannot create unbounded diagnostic logs.
  function signalUnauthorized(env: Env) {
    const at = Date.now();
    if (at - lastAuthorizationSignalAt < 60_000) return;
    lastAuthorizationSignalAt = at;
    console.error(JSON.stringify({ event: "site_search_worker", service: "cloudflare-worker", environment: "production",
      release: env.WORKER_VERSION?.id ?? "unknown", outcome: "unauthorized", statusClass: "4xx" }));
  }
  return {
    async fetch(_request: Request, env: Env): Promise<Response> {
      signalUnauthorized(env);
      return json(401, { error: "unauthorized" });
    },
  };
}

/** Serves a caller that a service binding already proved. */
export function createSiteSearchWorker(dependencies: { now?: () => number } = {}) {
  const now = dependencies.now ?? (() => performance.now());

  return {
    async fetch(request: Request, env: Env): Promise<Response> {
      const { pathname: route } = new URL(request.url);
      if (request.method !== "POST" || (route !== "/search" && route !== "/business-type")) return json(404, { error: "not_found" });

      if (route === "/business-type") {
        const typeRequest = await readBusinessTypeRequest(request);
        if (!typeRequest) return invalidRequest(request, env, route);
        return answer({ request, env, route, now }, async () => {
          if (!env.AI) throw new Error("model not bound");
          const type = await chooseBusinessType(env.AI, typeRequest.need, typeRequest.types);
          return { value: { type: type ?? null }, chunkCount: type === undefined ? 0 : 1 };
        });
      }

      const searchRequest = await readRequest(request);
      if (!searchRequest) return invalidRequest(request, env, route);
      return answer({ request, env, route, now }, async () => {
        const chunks = await searchOwnIndex(env, searchRequest);
        return { value: { chunks }, chunkCount: chunks.length };
      });
    },
  };
}

/** Serves the `WebRenderer` entrypoint in `entry.ts`: the service binding already proves the caller. */
export const serveBoundRenderer = createSiteSearchWorker().fetch;

export default { fetch: createPublicSiteSearchWorker().fetch } satisfies ExportedHandler<Env>;
