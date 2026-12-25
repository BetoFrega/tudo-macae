import { cache } from "react";
import { headers } from "next/headers";
import { edgeRequestIdHeader, requestCorrelationId } from "@tudomacae/www-origin-routing/contract";
import { connection } from "next/server";
import { ReleaseFlagUnavailable } from "@/integrations/release-control/releaseFlagUnavailable";
import { operationalContext } from "@/lib/operationalContext";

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

interface Release { flagKey: string; event: string; context: string; read: (flagKey: string) => Promise<unknown> }

/** Evaluates the flag outside a render, such as in the proxy, and reports a failure at most every 30 seconds. */
export function createReleaseReader({ flagKey, event, context, read }: Release) {
  let nextFailureReportAt = 0;
  return (correlationId: string | undefined) => resolveReleaseVisibility(() => read(flagKey), (error) => {
    const now = Date.now();
    if (now < nextFailureReportAt) return;
    nextFailureReportAt = now + 30_000;
    console.warn(JSON.stringify({
      severity: "WARNING", event,
      ...operationalContext(),
      context,
      ...(correlationId ? { correlationId } : {}),
      flag: flagKey, outcome: "fallback",
      failure: error instanceof ReleaseFlagUnavailable ? error.category : "unknown",
    }));
  });
}

/** One decision per server render keeps every surface of a release consistent. */
export function createReleaseVisibility(release: Release) {
  const readRelease = createReleaseReader(release);
  return cache(async () => {
    await connection();
    return readRelease(requestCorrelationId((await headers()).get(edgeRequestIdHeader)));
  });
}
