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

async function post(path: string, env: Env, body: unknown) {
  let clock = 0;
  return createSiteSearchWorker({ now: () => (clock += 15) }).fetch(new Request(`https://search.test${path}`, {
    method: "POST",
    headers: { "x-request-id": "trace-1" },
    body: JSON.stringify(body),
  }), env);
}

const search = (env: Env, body: unknown) => post("/search", env, body);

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

const types = [{ id: "saude:dentistas", name: "Dentistas | Saúde" }, { id: "comercio:pets", name: "Pet shops | Comércio" }];
const decision = (probabilities: Record<string, number>) => vi.fn().mockResolvedValue({ answers: { type: { probabilities } } });

test.each([
  [{ t0: 0.51, t1: 0.3, none: 0.19 }, "saude:dentistas"],
  [{ t0: 0.1, t1: 0.86, none: 0.04 }, "comercio:pets"],
  [{ t0: 0.5, t1: 0.3, none: 0.2 }, null],
  [{ t0: 0.1, t1: 0.1, none: 0.8 }, null],
])("chooses among the offered types the one likelier than all the others together: %j", async (probabilities, type) => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const run = decision(probabilities);
  const response = await post("/business-type", environment(run), { need: " dor de dente ", types });

  expect(response.status).toBe(200);
  await expect(response.json()).resolves.toEqual({ type, durationMs: 15 });
  expect(run).toHaveBeenCalledExactlyOnceWith("@cf/cloudflare/clef-flash", expect.objectContaining({
    state: "dor de dente",
    questions: { type: expect.objectContaining({
      criteria: { t0: "Dentistas | Saúde", t1: "Pet shops | Comércio", none: "Nenhum destes tipos atende" },
    }) },
  }));
  expect(JSON.parse(String(log.mock.calls[0]?.[0]))).toMatchObject({ route: "/business-type", outcome: type ? "results" : "empty", correlationId: "trace-1" });
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/dente|dentista|pets/iu);
});

test.each([
  { need: "", types },
  { need: "x".repeat(201), types },
  { need: "dor" },
  { need: "dor", types: [] },
  { need: "dor", types: [null] },
  { need: "dor", types: [{ id: "a" }] },
  { need: "dor", types: [{ id: "a", name: "x".repeat(201) }] },
  { need: "dor", types: Array.from({ length: 255 }, (_, index) => ({ id: String(index), name: "Tipo" })) },
])("rejects an invalid choice of type before calling the model", async (body) => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const run = decision({});
  expect((await post("/business-type", environment(run), body)).status).toBe(400);
  expect(run).not.toHaveBeenCalled();
});

test("a failed choice of type answers like a failed search", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const failing = (message: string) => environment(vi.fn().mockRejectedValue(new Error(message)));
  expect((await post("/business-type", failing("Daily neurons quota exceeded"), { need: "dor", types })).status).toBe(429);
  expect((await post("/business-type", failing("model unavailable"), { need: "dor", types })).status).toBe(502);
  expect((await post("/unknown", environment(), { need: "dor", types })).status).toBe(404);
});
