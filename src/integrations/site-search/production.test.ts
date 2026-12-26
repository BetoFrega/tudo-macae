import { afterEach, expect, test, vi } from "vitest";
import { findBusinessType, searchSite } from "./production";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("logs one site_search line with the outcome and never the query or its results", async () => {
  // A loopback provider skips the runtime identity, so the provider call is the only fetch.
  vi.stubEnv("SITE_SEARCH_URL", "http://127.0.0.1:4555");
  const request = vi.fn<typeof fetch>(async () => Response.json({
    durationMs: 12,
    chunks: [{
      key: "https://www.tudomacae.com.br/negocio/b1/padaria-secreta",
      title: "Padaria Secreta",
      text: "Pães da consulta privada.",
    }],
  }));
  vi.stubGlobal("fetch", request);
  const info = vi.spyOn(console, "info").mockImplementation(() => {});
  const error = vi.spyOn(console, "error").mockImplementation(() => {});

  const response = await searchSite("consulta privada", "businesses", { correlationId: "8f1e2d3c4b5a6978-GRU" });

  expect(response).toMatchObject({ outcome: "results", results: [{ title: "Padaria Secreta" }] });
  expect(new Headers(request.mock.calls[0]?.[1]?.headers).get("x-request-id")).toBe("8f1e2d3c4b5a6978-GRU");
  expect(error).not.toHaveBeenCalled();
  expect(info).toHaveBeenCalledOnce();
  const [line] = info.mock.calls[0] as [string];
  expect(JSON.parse(line)).toMatchObject({
    severity: "INFO",
    event: "site_search",
    route: "/busca",
    outcome: "results",
    filter: "businesses",
    resultCount: 1,
    providerDurationMs: 12,
    correlationId: "8f1e2d3c4b5a6978-GRU",
  });
  expect(line).not.toMatch(/consulta|privada|secreta|negocio\//iu);
});

const types = [{ id: "saude:dentistas", name: "Dentistas | Saúde" }];

test.each([
  ["the chosen type", Response.json({ type: "saude:dentistas", durationMs: 9 }), "saude:dentistas", { severity: "INFO", outcome: "results", resultCount: 1, providerDurationMs: 9 }],
  ["no type", Response.json({ type: null, durationMs: 9 }), undefined, { severity: "INFO", outcome: "empty", resultCount: 0 }],
  ["no type from a search Worker that lacks the route", Response.json({ error: "not_found" }, { status: 404 }), undefined, { severity: "ERROR", outcome: "provider-error", resultCount: 0 }],
])("finds %s and logs it without the need", async (_name, response, expected, logged) => {
  vi.stubEnv("SITE_SEARCH_URL", "http://127.0.0.1:4555");
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => response));
  const lines: string[] = [];
  for (const method of ["info", "error"] as const) vi.spyOn(console, method).mockImplementation(line => lines.push(String(line)));

  await expect(findBusinessType("dor de dente", types, { correlationId: "trace-1" })).resolves.toBe(expected);

  expect(lines).toHaveLength(1);
  expect(JSON.parse(lines[0]!)).toMatchObject({ event: "site_search", route: "/", filter: "business-type", correlationId: "trace-1", ...logged });
  expect(lines[0]).not.toMatch(/dente|dentistas/iu);
});
