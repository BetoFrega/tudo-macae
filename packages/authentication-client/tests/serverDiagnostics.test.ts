import { RequestCorrelationPropagator } from "@tudomacae/www-origin-routing/correlation";
import { createWwwOriginRouter } from "@tudomacae/www-origin-routing/router";
import { afterEach, expect, test, vi } from "vitest";
import { context, propagation, ROOT_CONTEXT, trace, type TextMapPropagator } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { CompositePropagator, W3CBaggagePropagator, W3CTraceContextPropagator } from "@opentelemetry/core";
import { TracerProvider } from "@opentelemetry/sdk-trace";
import { configuredAuthenticationClient } from "../server";

/** Registers tracing the way the Next.js host does: provider, async context and propagation. */
function registerTracing(propagator: TextMapPropagator = new CompositePropagator({
  propagators: [new W3CTraceContextPropagator(), new W3CBaggagePropagator()],
})): TracerProvider {
  const provider = new TracerProvider();
  trace.setGlobalTracerProvider(provider);
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  propagation.setGlobalPropagator(propagator);
  return provider;
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  propagation.disable();
  context.disable();
  trace.disable();
});

test("SSR calls join the active Next trace even when that trace is unsampled", async () => {
  vi.stubEnv("AUTHENTICATION_API_URL", "https://api.test");
  vi.stubEnv("PUBLIC_APP_ORIGIN", "https://www.test");
  vi.stubEnv("AUTHENTICATION_DIAGNOSTICS_ENABLED", "true");
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const request = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 503 }));
  const provider = registerTracing();
  const traceId = "a".repeat(32);
  const spanId = "b".repeat(16);
  try {
    await context.with(trace.setSpanContext(context.active(), { traceId, spanId, traceFlags: 0 }), async () => {
      await expect(configuredAuthenticationClient().session("private-cookie-sentinel")).rejects.toThrow("Authentication authority unavailable");
    });
    expect(request).toHaveBeenCalledOnce();
    expect(String(request.mock.calls[0][0])).toBe("https://api.test/api/trpc/session?input=null");
    expect(new Headers(request.mock.calls[0][1]?.headers).get("traceparent")).toBe(`00-${traceId}-${spanId}-00`);
    expect(log).toHaveBeenCalledOnce();
    expect(JSON.parse(String(log.mock.calls[0][0]))).toMatchObject({ traceId, parentSpanId: spanId, failureCategory: "http_5xx" });
    expect(String(log.mock.calls[0][0])).not.toContain("private-cookie-sentinel");
  }
  finally { await provider.shutdown(); }
});

test("concurrent edge requests retain their roots across multiple SSR API calls without mixing context", async () => {
  vi.stubEnv("AUTHENTICATION_API_URL", "https://api.test");
  vi.stubEnv("PUBLIC_APP_ORIGIN", "https://www.test");
  vi.stubEnv("AUTHENTICATION_DIAGNOSTICS_ENABLED", "true");
  const events: unknown[] = [];
  vi.spyOn(console, "error").mockImplementation(line => events.push(JSON.parse(String(line))));
  const ids = ["8f1e2d3c4b5a6978-GRU", "8f1e2d3c4b5a6979-GRU"];
  const outgoing: Headers[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, options) => {
    outgoing.push(new Headers(options?.headers));
    await Promise.resolve();
    return new Response(null, { status: 503 });
  });
  const provider = registerTracing(new RequestCorrelationPropagator());
  const router = createWwwOriginRouter({
    log() {},
    async fetchWebWorker(incoming) {
      const extracted = propagation.extract(ROOT_CONTEXT, incoming.headers, { keys: carrier => [...carrier.keys()], get: (carrier, key) => carrier.get(key) ?? undefined });
      return context.with(extracted, async () => {
        const client = configuredAuthenticationClient();
        await expect(client.session("private-cookie-sentinel")).rejects.toThrow();
        await expect(client.procedure("account", null)).rejects.toThrow();
        return new Response(null, { status: 503 });
      });
    },
  });
  try {
    await Promise.all(ids.map(id => router.fetch(new Request("https://www.tudomacae.com.br/", { headers: { "cf-ray": id, "x-www-request-id": "forged-browser-sentinel", "x-correlation-id": "ffffffff-0000-4000-8000-000000000001" } }))));
    expect(outgoing).toHaveLength(4);
    for (const id of ids) expect(outgoing.filter(headers => headers.get("x-correlation-id") === id)).toHaveLength(2);
    expect(new Set(outgoing.map(headers => headers.get("x-request-id"))).size).toBe(4);
    expect(events).toHaveLength(4);
    for (const id of ids) expect(events.filter(event => (event as { correlationId: string }).correlationId === id)).toHaveLength(2);
    expect(JSON.stringify(events)).not.toContain("sentinel");
  }
  finally { await provider.shutdown(); }
});
