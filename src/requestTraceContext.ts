import { RequestCorrelationPropagator } from "@tudomacae/www-origin-routing/correlation";
import { context, propagation, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { CompositePropagator, W3CTraceContextPropagator } from "@opentelemetry/core";
import { AlwaysOffSampler, TracerProvider } from "@opentelemetry/sdk-trace";

let registered = false;

/**
 * Carries the request's correlation and W3C trace identifiers to the authentication calls
 * it makes (packages/authentication-client/server.ts). Spans are never recorded or exported:
 * without the provider, a request that arrives without `traceparent` would have no trace ID.
 */
export function registerRequestTraceContext() {
  if (registered) return;
  registered = true;
  trace.setGlobalTracerProvider(new TracerProvider({ sampler: new AlwaysOffSampler() }));
  // Framework spans run across async boundaries, so reading the active context needs this manager.
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  propagation.setGlobalPropagator(new CompositePropagator({ propagators: [new W3CTraceContextPropagator(), new RequestCorrelationPropagator()] }));
}
