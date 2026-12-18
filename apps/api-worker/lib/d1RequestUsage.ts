import { requestRoute } from "./requestRoute";

/** The aggregate part of one `db.batch` that both Classifieds and Editorial persistence report. */
export type D1BatchMetrics = { statements: number; rowsRead: number; rowsWritten: number; durationMs: number; failed?: boolean | undefined };

/**
 * Sums the persistence batches of one invocation and logs them once per request.
 * Each batch, failed or not, is one D1 round trip; `prepare().first()`/`run()` outside persistence
 * (accounts, sessions, favorites) is not counted.
 */
export function createD1RequestUsage() {
  const totals = { roundTrips: 0, failedRoundTrips: 0, statements: 0, rowsRead: 0, rowsWritten: 0, durationMs: 0 };
  let operation: string | undefined;
  return {
    observe(metrics: D1BatchMetrics) {
      totals.roundTrips += 1;
      if (metrics.failed) totals.failedRoundTrips += 1;
      totals.statements += metrics.statements;
      totals.rowsRead += metrics.rowsRead;
      totals.rowsWritten += metrics.rowsWritten;
      totals.durationMs += metrics.durationMs;
    },
    /**
     * The validated operation of a multiplexed procedure; its protocol enum keeps it bounded.
     * A tRPC HTTP batch runs several procedures against the same totals, so it reads `multiple`.
     */
    nameOperation(name: string) {
      operation = operation === undefined || operation === name ? name : "multiple";
    },
    /** No event for a request without batches. The event carries no SQL, bindings, raw path, entity identifiers or row values. */
    log(request: { env: Env; pathname: string; status: number; requestId: string; correlationId: string }) {
      if (!totals.roundTrips) return;
      console.info(JSON.stringify({
        event: "api.request.d1_usage", service: "api-worker", environment: request.env.WORKERS_ENVIRONMENT ?? "unknown",
        release: request.env.CF_VERSION_METADATA?.id ?? "unknown", outcome: request.status >= 500 ? "failed" : "succeeded",
        route: requestRoute(request.pathname), ...(operation ? { operation } : {}),
        statusClass: `${Math.floor(request.status / 100)}xx`, requestId: request.requestId, correlationId: request.correlationId,
        d1RoundTrips: totals.roundTrips, d1FailedRoundTrips: totals.failedRoundTrips, d1Statements: totals.statements, d1RowsRead: totals.rowsRead,
        d1RowsWritten: totals.rowsWritten, d1DurationMs: Math.round(totals.durationMs),
      }));
    },
  };
}
export type D1RequestUsage = ReturnType<typeof createD1RequestUsage>;
