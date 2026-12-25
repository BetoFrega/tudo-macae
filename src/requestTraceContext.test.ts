import { requestCorrelationContextKey } from "@tudomacae/www-origin-routing/correlation";
import { context, propagation, ROOT_CONTEXT, trace } from "@opentelemetry/api";
import { afterEach, expect, test, vi } from "vitest";
import { registerRequestTraceContext } from "./requestTraceContext";

afterEach(() => {
  context.disable();
  trace.disable();
  propagation.disable();
});

test("keeps the request's correlation and a trace ID across async work without recording or sending spans", async () => {
  const send = vi.spyOn(globalThis, "fetch");
  registerRequestTraceContext();
  registerRequestTraceContext();

  const rootId = "8f1e2d3c4b5a6978-GRU";
  const extracted = propagation.extract(ROOT_CONTEXT, { "x-www-request-id": rootId });
  await context.with(extracted, () => trace.getTracer("test").startActiveSpan("request", async (span) => {
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(context.active().getValue(requestCorrelationContextKey)).toBe(rootId);
    expect(trace.getSpanContext(context.active())?.traceId).toMatch(/^(?!0{32})[a-f\d]{32}$/u);
    expect(span.isRecording()).toBe(false);
    span.end();
  }));

  expect(send).not.toHaveBeenCalled();
  send.mockRestore();
});
