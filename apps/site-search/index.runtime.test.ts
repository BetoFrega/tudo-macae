import { afterEach, expect, test, vi } from "vitest";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { createSiteSearchWorker, serveBoundRenderer } from "./index";
import { hybridSearch } from "./hybridSearch";

vi.mock("./hybridSearch", () => ({ hybridSearch: vi.fn() }));

const { privateKey, publicKey } = await generateKeyPair("RS256");
const keys = createLocalJWKSet({ keys: [{ ...await exportJWK(publicKey), kid: "google-test", alg: "RS256" }] });
const account = "runtime@example.iam.gserviceaccount.com";

function environment(search: AiSearchInstance["search"]) {
  return {
    AI_SEARCH: { search } as AiSearchInstance,
    OIDC_AUDIENCE: "https://search.test",
    OIDC_SERVICE_ACCOUNT: account,
    WORKER_VERSION: { id: "version-1" },
  } satisfies Env;
}

async function token(overrides: Record<string, unknown> = {}) {
  return new SignJWT({ email: account, email_verified: true, ...overrides })
    .setProtectedHeader({ alg: "RS256", kid: "google-test" }).setIssuer("https://accounts.google.com")
    .setAudience("https://search.test").setSubject("123456").setIssuedAt().setExpirationTime("1h")
    .sign(privateKey);
}

async function search(env: Env, body: unknown, bearer?: string) {
  let clock = 0;
  return createSiteSearchWorker({ keys, now: () => (clock += 15) }).fetch(new Request("https://search.test/search", {
    method: "POST",
    headers: { "authorization": `Bearer ${bearer ?? await token()}`, "x-request-id": "trace-1" },
    body: JSON.stringify(body),
  }), env);
}

afterEach(() => vi.restoreAllMocks());

test("retrieves hybrid chunks without generation and returns only key, title and text", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const aiSearch = vi.fn<AiSearchInstance["search"]>().mockResolvedValue({
    search_query: "padaria",
    chunks: [
      { id: "1", type: "text", score: 0.9, text: "Pães", item: { key: "https://www.tudomacae.com.br/negocio/b1/padaria", metadata: { title: "Padaria", description: "x" } } },
      { id: "2", type: "text", score: 0.5, text: "Mais pães", item: { key: "https://www.tudomacae.com.br/negocio/b1/padaria" } },
    ],
  });

  const response = await search(environment(aiSearch), { query: "  padaria  " });
  expect(response.status).toBe(200);
  await expect(response.json()).resolves.toEqual({
    durationMs: 15,
    chunks: [
      { key: "https://www.tudomacae.com.br/negocio/b1/padaria", title: "Padaria", text: "Pães" },
      { key: "https://www.tudomacae.com.br/negocio/b1/padaria", text: "Mais pães" },
    ],
  });
  expect(aiSearch).toHaveBeenCalledWith({
    query: "padaria",
    ai_search_options: {
      retrieval: { retrieval_type: "hybrid", max_num_results: 50, return_on_failure: false },
      query_rewrite: { enabled: false },
      reranking: { enabled: false },
    },
  });
});

test("denies requests without the runtime identity before touching AI Search", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const aiSearch = vi.fn<AiSearchInstance["search"]>();

  for (const bearer of ["static-secret", await token({ email: "other@example.iam.gserviceaccount.com" }), await token({ email_verified: false })]) {
    expect((await search(environment(aiSearch), { query: "padaria" }, bearer)).status).toBe(401);
  }
  expect(aiSearch).not.toHaveBeenCalled();
});

test("serves the web renderer binding without a Google token", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const aiSearch = vi.fn<AiSearchInstance["search"]>().mockResolvedValue({ search_query: "padaria", chunks: [] });
  const response = await serveBoundRenderer(new Request("https://search.test/search", {
    method: "POST", body: JSON.stringify({ query: "padaria" }),
  }), environment(aiSearch));
  expect(response.status).toBe(200);
  expect(aiSearch).toHaveBeenCalledOnce();
});

test.each([{}, { query: "" }, { query: 42 }, { query: "x".repeat(201) }])("rejects the invalid query %j", async (body) => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const aiSearch = vi.fn<AiSearchInstance["search"]>();

  expect((await search(environment(aiSearch), body)).status).toBe(400);
  expect(aiSearch).not.toHaveBeenCalled();
});

test("distinguishes an exhausted allowance from other provider failures", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});

  const quota = await search(environment(vi.fn().mockRejectedValue(new Error("Daily neurons quota exceeded"))), { query: "padaria" });
  const failure = await search(environment(vi.fn().mockRejectedValue(new Error("index padaria-secreta unavailable"))), { query: "padaria secreta" });

  expect(quota.status).toBe(429);
  expect(failure.status).toBe(502);
  expect(log.mock.calls.map(([line]) => JSON.parse(String(line)))).toEqual([
    expect.objectContaining({ event: "site_search_worker", outcome: "quota", statusClass: "4xx", correlationId: "trace-1", release: "version-1" }),
    expect.objectContaining({ event: "site_search_worker", outcome: "provider-error", statusClass: "5xx", durationMs: 15 }),
  ]);
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/padaria|secreta|neurons/u);
});

test("logs results without the query, keys or text", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  await search(environment(vi.fn().mockResolvedValue({
    search_query: "oficina",
    chunks: [{ id: "1", type: "text", score: 1, text: "Motos", item: { key: "https://www.tudomacae.com.br/negocio/b2/oficina" } }],
  })), { query: "oficina" });

  expect(JSON.parse(String(log.mock.calls[0]?.[0]))).toMatchObject({ outcome: "results", chunkCount: 1, statusClass: "2xx" });
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/oficina|Motos|negocio/u);
});

test("filters by the declared result types when asked", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const aiSearch = vi.fn<AiSearchInstance["search"]>().mockResolvedValue({ search_query: "forno", chunks: [] });

  expect((await search(environment(aiSearch), { query: "forno", types: ["ad", "business"] })).status).toBe(200);
  expect(aiSearch.mock.calls[0]?.[0]).toMatchObject({
    ai_search_options: { retrieval: { filters: { search_result_type: { $in: ["ad", "business"] } } } },
  });
});

test.each([{ types: "ad" }, { types: ["ad", "admin"] }, { types: [] }])("rejects the invalid types %j", async (extra) => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const aiSearch = vi.fn<AiSearchInstance["search"]>();

  expect((await search(environment(aiSearch), { query: "forno", ...extra })).status).toBe(400);
  expect(aiSearch).not.toHaveBeenCalled();
});

const page = (path: string) => `https://www.tudomacae.com.br${path}`;
const aiChunk = (path: string) => ({ id: path, type: "text", score: 1, text: "x", item: { key: page(path) } });

async function shadowed(ownIndex: () => Promise<Array<{ key: string; title: string; text: string }>>) {
  vi.mocked(hybridSearch).mockImplementation(ownIndex);
  const pending: Promise<unknown>[] = [];
  const env = { ...environment(vi.fn().mockResolvedValue({ search_query: "padaria", chunks: [aiChunk("/negocio/b1/padaria"), aiChunk("/negocio/b1/padaria"), aiChunk("/negocio/b2/forno"), aiChunk("/negocios")] })),
    SEARCH_DB: {} as D1Database, SEARCH_VECTORS: {} as VectorizeIndex, AI: { run: vi.fn().mockResolvedValue({ data: [[1, 0]] }) } as unknown as Ai };
  let clock = 0;
  const response = await createSiteSearchWorker({ keys, now: () => (clock += 15) }).fetch(new Request("https://search.test/search", {
    method: "POST", headers: { authorization: `Bearer ${await token()}` }, body: JSON.stringify({ query: "padaria" }),
  }), env, { waitUntil: promise => pending.push(promise) });
  await Promise.all(pending);
  return { response, pending };
}

test("compares the own index with AI Search after answering and logs only page counts", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const own = [{ key: page("/negocio/b1/padaria/"), title: "Padaria", text: "Pães" }, { key: page("/categoria/c/padarias"), title: "Padarias", text: "x" }];
  const { response, pending } = await shadowed(async () => own);

  expect(response.status).toBe(200);
  expect((await response.json() as { chunks: unknown[] }).chunks).toHaveLength(4);
  expect(pending).toHaveLength(1);
  expect(vi.mocked(hybridSearch).mock.calls[0]?.[1]).toEqual({ query: "padaria" });
  const shadow = JSON.parse(String(log.mock.calls.at(-1)?.[0]));
  expect(shadow).toMatchObject({ event: "site_search_shadow", outcome: "compared", primaryPages: 3, shadowPages: 2, overlap: 1, topMatch: true, filtered: false });
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/padaria|Pães|negocio/u);
});

test("a failing own index never changes the visitor's answer", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const { response } = await shadowed(async () => Promise.reject(new TypeError("vectorize down")));

  expect(response.status).toBe(200);
  expect(JSON.parse(String(error.mock.calls[0]?.[0]))).toMatchObject({ event: "site_search_shadow", outcome: "failed", errorName: "TypeError" });
});

test("skips the comparison where the own index is not bound", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const pending: Promise<unknown>[] = [];
  await createSiteSearchWorker({ keys }).fetch(new Request("https://search.test/search", {
    method: "POST", headers: { authorization: `Bearer ${await token()}` }, body: JSON.stringify({ query: "padaria" }),
  }), environment(vi.fn().mockResolvedValue({ search_query: "padaria", chunks: [] })), { waitUntil: promise => pending.push(promise) });
  await Promise.all(pending);
  expect(hybridSearch).not.toHaveBeenCalled();
});

async function flagged(flag: Partial<Flagship> | undefined, ownIndex: () => Promise<Array<{ key: string; title: string; text: string }>>) {
  vi.mocked(hybridSearch).mockImplementation(ownIndex);
  const aiSearch = vi.fn().mockResolvedValue({ search_query: "padaria", chunks: [aiChunk("/negocios")] });
  const env = { ...environment(aiSearch), SEARCH_DB: {} as D1Database, SEARCH_VECTORS: {} as VectorizeIndex,
    AI: { run: vi.fn().mockResolvedValue({ data: [[1, 0]] }) } as unknown as Ai, ...(flag ? { FLAGS: flag as Flagship } : {}) };
  const pending: Promise<unknown>[] = [];
  const response = await createSiteSearchWorker({ keys }).fetch(new Request("https://search.test/search", {
    method: "POST", headers: { authorization: `Bearer ${await token()}` }, body: JSON.stringify({ query: "padaria" }),
  }), env, { waitUntil: promise => pending.push(promise) });
  await Promise.all(pending);
  return { aiSearch, keys: (await response.json() as { chunks: Array<{ key: string }> }).chunks.map(chunk => chunk.key) };
}

const flagValue = (value: boolean, errorCode?: string) => ({ getBooleanDetails: vi.fn().mockResolvedValue({ flagKey: "site-search-own-index", value, ...(errorCode ? { errorCode } : {}) }) });
const ownAnswer = async () => [{ key: page("/negocio/b1/padaria"), title: "Padaria", text: "Pães" }];

test("with the flag on, the own index answers and AI Search is not called", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const { aiSearch, keys } = await flagged(flagValue(true), ownAnswer);
  expect(keys).toEqual([page("/negocio/b1/padaria")]);
  expect(aiSearch).not.toHaveBeenCalled();
  expect(JSON.parse(String(log.mock.calls.at(-1)?.[0]))).toMatchObject({ event: "site_search_worker", outcome: "results", provider: "own-index" });
});

test("with the flag off, missing or unreadable, AI Search answers", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  for (const flag of [flagValue(false), undefined, flagValue(true, "FLAG_NOT_FOUND"), { getBooleanDetails: vi.fn().mockRejectedValue(new Error("down")) }]) {
    const { keys } = await flagged(flag, ownAnswer);
    expect(keys).toEqual([page("/negocios")]);
  }
});

test("a failing own index falls back to AI Search without a second own-index query", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const { keys } = await flagged(flagValue(true), async () => Promise.reject(new TypeError("vectorize down")));
  expect(keys).toEqual([page("/negocios")]);
  expect(hybridSearch).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(error.mock.calls[0]?.[0]))).toMatchObject({ event: "site_search_own_index", outcome: "failed", errorName: "TypeError" });
  expect(JSON.parse(String(log.mock.calls.at(-1)?.[0]))).toMatchObject({ event: "site_search_worker", provider: "ai-search", fallback: true });
});
