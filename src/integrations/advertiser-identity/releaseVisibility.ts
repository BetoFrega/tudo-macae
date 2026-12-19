import { cache } from "react";
import { headers } from "next/headers";
import { edgeRequestIdHeader, requestCorrelationId } from "@tudomacae/www-origin-routing/contract";
import { connection } from "next/server";
import { ReleaseFlagUnavailable } from "@tudomacae/release-control/unavailable";

/** Only an explicit boolean `true` exposes the release; every other outcome keeps it hidden. */
export async function resolveReleaseVisibility(evaluate: () => Promise<unknown>, report: (error: unknown) => void) {
  try {
    return await evaluate() === true;
  }
  catch (error) {
    report(error);
    return false;
  }
}

/** One decision per server render keeps every surface of a release consistent. */
export function createReleaseVisibility({ flagKey, event, context, read }: { flagKey: string; event: string; context: string; read: (flagKey: string) => Promise<unknown> }) {
  let nextFailureReportAt = 0;
  return cache(async () => {
    await connection();
    const requestHeaders = await headers();
    const correlationId = requestCorrelationId(requestHeaders.get(edgeRequestIdHeader));
    return resolveReleaseVisibility(() => read(flagKey), (error) => {
      const now = Date.now();
      if (now < nextFailureReportAt) return;
      nextFailureReportAt = now + 30_000;
      console.warn(JSON.stringify({
        severity: "WARNING", event,
        service: process.env.K_SERVICE ?? "next",
        environment: process.env.NEXT_PUBLIC_APP_ENV ?? process.env.NODE_ENV,
        release: process.env.K_REVISION ?? process.env.NEXT_PUBLIC_APP_RELEASE ?? "unknown",
        context,
        ...(correlationId ? { correlationId } : {}),
        flag: flagKey, outcome: "fallback",
        failure: error instanceof ReleaseFlagUnavailable ? error.category : "unknown",
      }));
    });
  });
}
