import { decisionInstructions, decisionModel, searchBusinessTypes } from "./businessTypes";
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

// One event per answered search: outcome, sizes and latency, never the query, keys or text.
function logSearch(request: Request, env: Env, fields: { outcome: Outcome; status: number; chunkCount?: number; durationMs?: number; errorName?: string }) {
  const correlationId = request.headers.get("x-request-id");
  const line = JSON.stringify({
    event: "site_search_worker", service: "cloudflare-worker", environment: "production",
    release: env.WORKER_VERSION?.id ?? "unknown", route: "/search",
    statusClass: `${Math.floor(fields.status / 100)}xx`, ...fields,
    ...(correlationId && /^[a-zA-Z0-9_-]{1,128}$/u.test(correlationId) ? { correlationId } : {}),
  });
  if (fields.status >= 500 || fields.outcome === "quota") console.error(line);
  else console.log(line);
}

type SearchRequest = NonNullable<Awaited<ReturnType<typeof readRequest>>>;

// Result keys are page URLs on the canonical origin; the web app presents their paths.
const siteOrigin = "https://www.tudomacae.com.br";

function searchOwnIndex(env: Env, searchRequest: SearchRequest) {
  const bindings = ownIndexBindings(env);
  if (!bindings) throw new Error("own index not bound");
  // Only the home mural searches Subcategories alone, to learn which type solves a need.
  if (searchRequest.types?.length === 1 && searchRequest.types[0] === "subcategory") {
    return searchBusinessTypes({ db: bindings.db, async decide(need, options) {
      const { answers } = await bindings.ai.run(decisionModel, {
        model: "clef-flash", state: need,
        questions: { type: { type: "choice", instructions: decisionInstructions, criteria: options } },
      }) as { answers: { type: { probabilities: Record<string, number> } } };
      return answers.type.probabilities;
    } }, searchRequest.query, siteOrigin);
  }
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
      if (request.method !== "POST" || new URL(request.url).pathname !== "/search") return json(404, { error: "not_found" });

      const searchRequest = await readRequest(request);
      if (!searchRequest) {
        logSearch(request, env, { outcome: "invalid-request", status: 400 });
        return json(400, { error: "invalid_query" });
      }

      const startedAt = now();
      try {
        const chunks = await searchOwnIndex(env, searchRequest);
        const durationMs = Math.round(now() - startedAt);
        logSearch(request, env, { outcome: chunks.length ? "results" : "empty", status: 200, chunkCount: chunks.length, durationMs });
        return json(200, { chunks, durationMs });
      }
      catch (error) {
        const durationMs = Math.round(now() - startedAt);
        if (isQuotaFailure(error)) {
          logSearch(request, env, { outcome: "quota", status: 429, durationMs });
          return json(429, { error: "quota" });
        }
        logSearch(request, env, { outcome: "provider-error", status: 502, durationMs, errorName: error instanceof Error ? error.name : "unknown" });
        return json(502, { error: "provider" });
      }
    },
  };
}

/** Serves the `WebRenderer` entrypoint in `entry.ts`: the service binding already proves the caller. */
export const serveBoundRenderer = createSiteSearchWorker().fetch;

export default { fetch: createPublicSiteSearchWorker().fetch } satisfies ExportedHandler<Env>;
