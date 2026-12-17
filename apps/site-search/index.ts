import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { hybridSearch } from "./hybridSearch";
import { embeddingModel, ownIndexBindings } from "./ownIndex";

const maximumQueryLength = 200;
// Several chunks per page and the app-side type filter both consume results.
const maximumChunks = 50;
const googleKeys = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"), { timeoutDuration: 5_000 });

type Outcome = "results" | "empty" | "quota" | "provider-error" | "invalid-request";
type Provider = "ai-search" | "own-index";
// Boolean Flagship flag: on, the own index answers visitors; off, missing or unreadable, AI Search does.
const ownIndexFlag = "site-search-own-index";

async function hasValidIdentity(request: Request, env: Env, keys: JWTVerifyGetKey) {
  const authorization = request.headers.get("authorization") ?? "";
  if (!authorization.startsWith("Bearer ") || authorization.length > 8192
    || !env.OIDC_AUDIENCE || !env.OIDC_SERVICE_ACCOUNT) return false;
  try {
    const { payload } = await jwtVerify(authorization.slice(7), keys, {
      algorithms: ["RS256"], audience: env.OIDC_AUDIENCE,
      issuer: ["https://accounts.google.com", "accounts.google.com"],
      requiredClaims: ["exp", "iat", "sub", "email"],
    });
    return payload.email === env.OIDC_SERVICE_ACCOUNT && payload.email_verified === true;
  }
  catch { return false; }
}

function json(status: number, value: unknown) {
  return Response.json(value, { status, headers: { "cache-control": "private, no-store" } });
}

// Mirrors SiteSearchResultType; the custom metadata field is `search_result_type`.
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

/** AI Search reports exhausted free-tier allowances as errors, without a stable code. */
function isQuotaFailure(error: unknown) {
  return error instanceof Error && /quota|rate.?limit|too many requests|\b429\b|neurons/iu.test(error.message);
}

function text(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

// One event per answered search: outcome, sizes and latency, never the query, keys or text.
function logSearch(request: Request, env: Env, fields: { outcome: Outcome; status: number; chunkCount?: number; durationMs?: number; provider?: Provider; fallback?: boolean }) {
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

function answeredChunks(response: Awaited<ReturnType<AiSearchInstance["search"]>>) {
  return response.chunks.flatMap((chunk) => {
    const key = text(chunk.item.key);
    if (!key || typeof chunk.text !== "string") return [];
    const title = text(chunk.item.metadata?.title);
    return [{ key, text: chunk.text, ...(title ? { title } : {}) }];
  });
}

type SearchRequest = NonNullable<Awaited<ReturnType<typeof readRequest>>>;

function searchIndex(env: Env, searchRequest: SearchRequest) {
  // Retrieval only: no query rewriting, reranking or generation, which spend Workers AI allowance.
  return env.AI_SEARCH.search({
    query: searchRequest.query,
    ai_search_options: {
      retrieval: {
        retrieval_type: "hybrid",
        max_num_results: maximumChunks,
        return_on_failure: false,
        ...(searchRequest.types ? { filters: { search_result_type: { $in: searchRequest.types } } } : {}),
      },
      query_rewrite: { enabled: false },
      reranking: { enabled: false },
    },
  });
}

// Own-index keys use the canonical origin, as AI Search's crawler does.
const siteOrigin = "https://www.tudomacae.com.br";
const shadowDepth = 10;

function topPages(keys: string[]) {
  const pages: string[] = [];
  for (const key of keys) {
    const path = URL.canParse(key) ? new URL(key).pathname.replace(/\/$/u, "") || "/" : key;
    if (!pages.includes(path)) pages.push(path);
    if (pages.length === shadowDepth) break;
  }
  return pages;
}

/**
 * Runs the same request against the own index after the visitor's answer and logs how many of
 * AI Search's top pages it also returns, and how fast; never the query, keys or text.
 */
async function shadowSearch(env: Env, searchRequest: SearchRequest, primaryKeys: string[], now: () => number) {
  if (!ownIndexBindings(env)) return;
  const startedAt = now();
  const base = { event: "site_search_shadow", service: "cloudflare-worker", environment: "production", release: env.WORKER_VERSION?.id ?? "unknown" };
  try {
    const chunks = await searchOwnIndex(env, searchRequest);
    const primary = topPages(primaryKeys);
    const shadow = topPages(chunks.map(chunk => chunk.key));
    console.log(JSON.stringify({ ...base, outcome: "compared", durationMs: Math.round(now() - startedAt),
      primaryPages: primary.length, shadowPages: shadow.length, overlap: shadow.filter(page => primary.includes(page)).length,
      topMatch: primary.length > 0 && primary[0] === shadow[0], filtered: Boolean(searchRequest.types) }));
  }
  catch (error) {
    console.error(JSON.stringify({ ...base, outcome: "failed", durationMs: Math.round(now() - startedAt), errorName: error instanceof Error ? error.name : "unknown" }));
  }
}

function scheduleShadowSearch(context: Pick<ExecutionContext, "waitUntil"> | undefined, ...comparison: Parameters<typeof shadowSearch>) {
  context?.waitUntil(shadowSearch(...comparison));
}

async function ownIndexServes(env: Env) {
  if (!env.FLAGS || !ownIndexBindings(env)) return false;
  try {
    const details = await env.FLAGS.getBooleanDetails(ownIndexFlag, false);
    return !details.errorCode && details.value === true;
  }
  catch { return false; }
}

function searchOwnIndex(env: Env, searchRequest: SearchRequest) {
  const bindings = ownIndexBindings(env)!;
  return hybridSearch({ db: bindings.db, vectors: bindings.vectors, async embedQuery(query) {
    const { data } = await bindings.ai.run(embeddingModel, { queries: [query] }) as { data: number[][] };
    return data[0]!;
  } }, searchRequest, siteOrigin);
}

export function createSiteSearchWorker(dependencies: { keys?: JWTVerifyGetKey; now?: () => number; boundRenderer?: boolean } = {}) {
  const now = dependencies.now ?? (() => performance.now());
  let lastAuthorizationSignalAt = -Infinity;
  // Unauthenticated traffic cannot create unbounded diagnostic logs.
  function signalUnauthorized(env: Env) {
    const at = Date.now();
    if (at - lastAuthorizationSignalAt < 60_000) return;
    lastAuthorizationSignalAt = at;
    console.error(JSON.stringify({ event: "site_search_worker", service: "cloudflare-worker", environment: "production",
      release: env.WORKER_VERSION?.id ?? "unknown", outcome: "unauthorized", statusClass: "4xx" }));
  }

  /** The own index's answer, or null when it failed and AI Search must answer instead. */
  async function answerFromOwnIndex(request: Request, env: Env, searchRequest: SearchRequest, startedAt: number) {
    try {
      const chunks = await searchOwnIndex(env, searchRequest);
      const durationMs = Math.round(now() - startedAt);
      logSearch(request, env, { outcome: chunks.length ? "results" : "empty", status: 200, chunkCount: chunks.length, durationMs, provider: "own-index" });
      return json(200, { chunks, durationMs });
    }
    catch (error) {
      // AI Search still answers while it exists, so an own-index failure costs the visitor only latency.
      console.error(JSON.stringify({ event: "site_search_own_index", service: "cloudflare-worker", environment: "production",
        release: env.WORKER_VERSION?.id ?? "unknown", outcome: "failed", errorName: error instanceof Error ? error.name : "unknown" }));
      return null;
    }
  }

  async function answerFromAiSearch(request: Request, env: Env, searchRequest: SearchRequest, startedAt: number,
    { fallback, context }: { fallback: boolean; context: Pick<ExecutionContext, "waitUntil"> | undefined }) {
    try {
      const response = await searchIndex(env, searchRequest);
      const durationMs = Math.round(now() - startedAt);
      const chunks = answeredChunks(response);
      logSearch(request, env, { outcome: chunks.length ? "results" : "empty", status: 200, chunkCount: chunks.length, durationMs, provider: "ai-search", ...(fallback ? { fallback } : {}) });
      // A fallback already ran the own index for this request.
      if (!fallback) scheduleShadowSearch(context, env, searchRequest, chunks.map(chunk => chunk.key), now);
      return json(200, { chunks, durationMs });
    }
    catch (error) {
      const durationMs = Math.round(now() - startedAt);
      if (isQuotaFailure(error)) {
        logSearch(request, env, { outcome: "quota", status: 429, durationMs, provider: "ai-search" });
        return json(429, { error: "quota" });
      }
      logSearch(request, env, { outcome: "provider-error", status: 502, durationMs, provider: "ai-search" });
      return json(502, { error: "provider" });
    }
  }
  return {
    async fetch(request: Request, env: Env, context?: Pick<ExecutionContext, "waitUntil">): Promise<Response> {
      if (!dependencies.boundRenderer && !await hasValidIdentity(request, env, dependencies.keys ?? googleKeys)) {
        signalUnauthorized(env);
        return json(401, { error: "unauthorized" });
      }
      if (request.method !== "POST" || new URL(request.url).pathname !== "/search") return json(404, { error: "not_found" });

      const searchRequest = await readRequest(request);
      if (!searchRequest) {
        logSearch(request, env, { outcome: "invalid-request", status: 400 });
        return json(400, { error: "invalid_query" });
      }

      const startedAt = now();
      const owned = await ownIndexServes(env) ? await answerFromOwnIndex(request, env, searchRequest, startedAt) : undefined;
      return owned ?? answerFromAiSearch(request, env, searchRequest, startedAt, { fallback: owned === null, context });
    },
  };
}

const worker = createSiteSearchWorker();
/** Serves the `WebRenderer` entrypoint in `entry.ts`: the service binding already proves the caller. */
export const serveBoundRenderer = createSiteSearchWorker({ boundRenderer: true }).fetch;

export default { fetch: worker.fetch } satisfies ExportedHandler<Env>;
