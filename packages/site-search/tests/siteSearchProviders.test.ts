import { describe, expect, test, vi } from "vitest";
import { askBusinessType, createSiteSearchWorkerProvider } from "../providers";

function workerWith(fetch: typeof globalThis.fetch, origin = "https://search.example.workers.dev") {
  return createSiteSearchWorkerProvider({
    origin,
    fetch,
    timeoutMs: 50,
    correlationId: () => "trace-1",
  });
}

describe("site search Worker provider", () => {
  test("sends the query without credentials and reads chunks", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json({
      durationMs: 31,
      chunks: [{ key: "https://www.tudomacae.com.br/negocio/b1/padaria", title: "Padaria", text: "Pães" }, { key: 1 }],
    }));

    await expect(workerWith(fetch).search("padaria")).resolves.toEqual({
      status: "ok",
      providerDurationMs: 31,
      chunks: [{ key: "https://www.tudomacae.com.br/negocio/b1/padaria", title: "Padaria", text: "Pães" }],
    });
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(String(url)).toBe("https://search.example.workers.dev/search");
    expect(init).toMatchObject({ method: "POST", body: JSON.stringify({ query: "padaria" }) });

    await workerWith(fetch).search("padaria", ["ad", "business"]);
    expect(fetch.mock.calls[1]?.[1]).toMatchObject({ body: JSON.stringify({ query: "padaria", types: ["ad", "business"] }) });
    expect(new Headers(init?.headers).has("authorization")).toBe(false);
    expect(new Headers(init?.headers).get("x-request-id")).toBe("trace-1");
  });

  test("accepts a loopback development provider", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json({ chunks: [] }));

    await expect(workerWith(fetch, "http://127.0.0.1:4555").search("padaria")).resolves.toEqual({ status: "ok", chunks: [] });
    expect(String(fetch.mock.calls[0]?.[0])).toBe("http://127.0.0.1:4555/search");
  });

  test.each([
    [429, "quota"],
    [503, "unavailable"],
    [502, "provider-error"],
    [401, "provider-error"],
  ] as const)("maps status %i to %s", async (status, expected) => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json({}, { status }));

    await expect(workerWith(fetch).search("padaria")).resolves.toEqual({ status: expected });
  });

  test("reports a malformed payload as a provider error", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response("<html>"));

    await expect(workerWith(fetch).search("padaria")).resolves.toEqual({ status: "provider-error" });
  });

  test("reports the deadline as a timeout", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
    }));

    await expect(workerWith(fetch).search("padaria")).resolves.toEqual({ status: "timeout" });
  });

  test.each([
    ["the network fails", "https://search.example.workers.dev", vi.fn().mockRejectedValue(new TypeError("fetch failed"))],
    ["the origin is not HTTPS", "http://search.example.workers.dev", vi.fn()],
    ["the origin is missing", "", vi.fn()],
  ])("reports unavailability when %s", async (_label, origin, fetch) => {
    await expect(workerWith(fetch, origin).search("padaria")).resolves.toEqual({ status: "unavailable" });
  });

  test("shares one deadline across the calls of a visitor search", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve(Response.json({ chunks: [] })), 40)))
      .mockImplementation((_url, init) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      }));
    const provider = workerWith(fetch);

    const startedAt = performance.now();
    await expect(provider.search("padaria", ["ad"])).resolves.toMatchObject({ status: "ok" });
    await expect(provider.search("padaria")).resolves.toEqual({ status: "timeout" });
    expect(performance.now() - startedAt).toBeLessThan(90);
  });

  test("does not call the Worker once the search deadline has passed", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
    }));
    const provider = workerWith(fetch);

    await expect(provider.search("padaria", ["ad"])).resolves.toEqual({ status: "timeout" });
    await expect(provider.search("padaria")).resolves.toEqual({ status: "timeout" });
    expect(fetch).toHaveBeenCalledOnce();
  });
});

describe("business type choice", () => {
  const types = [{ id: "saude:dentistas", name: "Dentistas | Saúde" }];
  const ask = (response: Response) => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(response);
    return { fetch, reply: askBusinessType({ origin: "https://search.example.workers.dev", fetch, timeoutMs: 50 }, "dor de dente", types) };
  };

  test("reads the chosen type, or none", async () => {
    const { fetch, reply } = ask(Response.json({ type: "saude:dentistas", durationMs: 31 }));
    await expect(reply).resolves.toEqual({ status: "ok", type: "saude:dentistas", providerDurationMs: 31 });
    expect(String(fetch.mock.calls[0]?.[0])).toBe("https://search.example.workers.dev/business-type");
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({ body: JSON.stringify({ need: "dor de dente", types }) });
    await expect(ask(Response.json({ type: null })).reply).resolves.toEqual({ status: "ok" });
  });

  test.each([
    ["an older Worker without the route", Response.json({ error: "not_found" }, { status: 404 })],
    ["a search answer", Response.json({ chunks: [{ key: "https://www.tudomacae.com.br/categoria/a", text: "" }] })],
    ["a type that was not offered", Response.json({ type: "comercio:papelaria" })],
  ])("takes no type from %s", async (_name, response) => {
    await expect(ask(response).reply).resolves.toEqual({ status: "provider-error" });
  });
});
