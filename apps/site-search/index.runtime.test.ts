import { afterEach, expect, test, vi } from "vitest";
import { createPublicSiteSearchWorker, createSiteSearchWorker, serveBoundRenderer } from "./index";
import { hybridSearch } from "./hybridSearch";

vi.mock("./hybridSearch", () => ({ hybridSearch: vi.fn() }));

const page = (path: string) => `https://www.tudomacae.com.br${path}`;

function environment(run: Ai["run"] = vi.fn().mockResolvedValue({ data: [[1, 0]] })) {
  return {
    SEARCH_DB: {} as D1Database,
    SEARCH_VECTORS: {} as VectorizeIndex,
    AI: { run } as unknown as Ai,
    WORKER_VERSION: { id: "version-1" },
  } satisfies Env;
}

async function search(env: Env, body: unknown) {
  let clock = 0;
  return createSiteSearchWorker({ now: () => (clock += 15) }).fetch(new Request("https://search.test/search", {
    method: "POST",
    headers: { "x-request-id": "trace-1" },
    body: JSON.stringify(body),
  }), env);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(hybridSearch).mockReset();
});

test("answers the own index's chunks for the normalized query on the canonical origin", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const chunks = [{ key: page("/negocio/b1/padaria"), title: "Padaria", text: "Pães" }];
  vi.mocked(hybridSearch).mockResolvedValue(chunks);

  const response = await search(environment(), { query: "  padaria  " });
  expect(response.status).toBe(200);
  await expect(response.json()).resolves.toEqual({ durationMs: 15, chunks });
  expect(vi.mocked(hybridSearch).mock.calls[0]?.slice(1)).toEqual([{ query: "padaria" }, "https://www.tudomacae.com.br"]);
});

test("embeds the query with the model's query instruction", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const run = vi.fn().mockResolvedValue({ data: [[0.5, 0.5]] });
  vi.mocked(hybridSearch).mockImplementation(async ports => (await ports.embedQuery("padaria"), []));

  await search(environment(run), { query: "padaria" });
  expect(run).toHaveBeenCalledWith("@cf/qwen/qwen3-embedding-0.6b", { queries: ["padaria"] });
});

test("a search among subcategories alone asks the decision model about the need, without embedding it", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const run = vi.fn().mockResolvedValue({ answers: { type: { probabilities: { t0: 0.9, none: 0.1 } } } });
  const row = { path: "/categoria/health/saude/dentists/dentistas", title: "Dentistas | Saúde", description: "", text: "Dentistas" };
  const env = { ...environment(run), SEARCH_DB: { prepare: () => ({ all: async () => ({ results: [row] }) }) } as unknown as D1Database };

  const response = await search(env, { query: "dor de dente", types: ["subcategory"] });
  await expect(response.json()).resolves.toMatchObject({ chunks: [{ key: page(row.path) }] });
  expect(run.mock.calls).toEqual([["@cf/cloudflare/clef-flash", { model: "clef-flash", state: "dor de dente", questions: { type: {
    type: "choice", instructions: expect.stringContaining("tipo de negócio"), criteria: { t0: "Dentistas | Saúde", none: expect.any(String) },
  } } }]]);
  expect(hybridSearch).not.toHaveBeenCalled();
});

test("denies every public HTTP request before searching, logging at most once a minute", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const worker = createPublicSiteSearchWorker();

  for (const authorization of [undefined, "Bearer static-secret"]) {
    const response = await worker.fetch(new Request("https://search.test/search", {
      method: "POST", ...(authorization ? { headers: { authorization } } : {}), body: JSON.stringify({ query: "padaria" }),
    }), environment());
    expect(response.status).toBe(401);
  }
  expect(hybridSearch).not.toHaveBeenCalled();
  expect(log).toHaveBeenCalledOnce();
  expect(JSON.parse(String(log.mock.calls[0]![0]))).toMatchObject({ event: "site_search_worker", outcome: "unauthorized", statusClass: "4xx" });
});

test("serves the web renderer binding", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.mocked(hybridSearch).mockResolvedValue([]);
  const response = await serveBoundRenderer(new Request("https://search.test/search", {
    method: "POST", body: JSON.stringify({ query: "padaria" }),
  }), environment());
  expect(response.status).toBe(200);
  expect(hybridSearch).toHaveBeenCalledOnce();
});

test.each([{}, { query: "" }, { query: 42 }, { query: "x".repeat(201) }])("rejects the invalid query %j", async (body) => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  expect((await search(environment(), body)).status).toBe(400);
  expect(hybridSearch).not.toHaveBeenCalled();
});

test("distinguishes an exhausted allowance from other index failures", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});

  vi.mocked(hybridSearch).mockRejectedValueOnce(new Error("Daily neurons quota exceeded"));
  const quota = await search(environment(), { query: "padaria" });
  vi.mocked(hybridSearch).mockRejectedValueOnce(new TypeError("index padaria-secreta unavailable"));
  const failure = await search(environment(), { query: "padaria secreta" });

  expect(quota.status).toBe(429);
  expect(failure.status).toBe(502);
  expect(log.mock.calls.map(([line]) => JSON.parse(String(line)))).toEqual([
    expect.objectContaining({ event: "site_search_worker", outcome: "quota", statusClass: "4xx", correlationId: "trace-1", release: "version-1" }),
    expect.objectContaining({ event: "site_search_worker", outcome: "provider-error", statusClass: "5xx", durationMs: 15, errorName: "TypeError" }),
  ]);
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/padaria|secreta|neurons/u);
});

test("answers 502 where the own index is not bound", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const response = await search({ WORKER_VERSION: { id: "version-1" } }, { query: "padaria" });
  expect(response.status).toBe(502);
  expect(hybridSearch).not.toHaveBeenCalled();
});

test("logs results without the query, keys or text", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  vi.mocked(hybridSearch).mockResolvedValue([{ key: page("/negocio/b2/oficina"), title: "Oficina", text: "Motos" }]);
  await search(environment(), { query: "oficina" });

  expect(JSON.parse(String(log.mock.calls[0]?.[0]))).toMatchObject({ outcome: "results", chunkCount: 1, statusClass: "2xx" });
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/oficina|Motos|negocio/u);
});

test("passes the declared result types to the index", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.mocked(hybridSearch).mockResolvedValue([]);

  expect((await search(environment(), { query: "forno", types: ["ad", "business"] })).status).toBe(200);
  expect(vi.mocked(hybridSearch).mock.calls[0]?.[1]).toEqual({ query: "forno", types: ["ad", "business"] });
});

test.each([{ types: "ad" }, { types: ["ad", "admin"] }, { types: [] }])("rejects the invalid types %j", async (extra) => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  expect((await search(environment(), { query: "forno", ...extra })).status).toBe(400);
  expect(hybridSearch).not.toHaveBeenCalled();
});
