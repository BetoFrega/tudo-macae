import { eventOrigin } from "./eventOrigin";

export interface FlagshipBinding {
  getBooleanDetails(flagKey: string, defaultValue: boolean): Promise<{ value: boolean; errorCode?: string }>;
}

/** Same Flagship flags the web Worker reads; a missing binding or an evaluation error keeps the feature closed. */
export async function flagReleased(flags: FlagshipBinding | undefined, flagKey: string): Promise<boolean> {
  if (!flags) return false;
  const details = await flags.getBooleanDetails(flagKey, false);
  return !details.errorCode && details.value === true;
}

/** Flagship gave no decision, which is not the same as a flag that is off. */
export class FlagEvaluationError extends Error {
  constructor(cause: unknown) {
    super("The feature flag could not be evaluated", { cause });
    this.name = "FlagEvaluationError";
  }
}

/** For an operation that would lose something if a failed evaluation passed for a flag that is off; the caller retries. */
export async function flagReleasedOrFailed(flags: FlagshipBinding | undefined, flagKey: string): Promise<boolean> {
  if (!flags) throw new FlagEvaluationError("missing_binding");
  const { value, errorCode } = await flags.getBooleanDetails(flagKey, false).catch((error: unknown) => {
    throw new FlagEvaluationError(error);
  });
  if (errorCode) throw new FlagEvaluationError(errorCode);
  return value === true;
}

type FlagEnvironment = { FLAGS?: FlagshipBinding; WORKERS_ENVIRONMENT?: string; CF_VERSION_METADATA?: { id: string } };

/** For an operation that must continue when Flagship fails: the feature closes and the failure is reported. */
export async function flagReleasedOrClosed(env: FlagEnvironment, flagKey: string, correlationId: string | null): Promise<boolean> {
  const report = (causeCode: string) => console.warn(JSON.stringify({ severity: "WARNING", event: "feature_flag_evaluation_failed", ...eventOrigin(env), correlationId, flagKey, outcome: "closed", causeCode }));
  if (!env.FLAGS) return false;
  try {
    const { value, errorCode } = await env.FLAGS.getBooleanDetails(flagKey, false);
    if (errorCode) report(errorCode);
    return !errorCode && value === true;
  }
  catch (error) {
    report(error instanceof Error ? error.name : "unknown");
    return false;
  }
}

/** One request decides the release once, so what a deletion records about its notice matches the notice it sends. */
export function decidedOnce(read: (() => Promise<boolean>) | undefined) {
  let decision: Promise<boolean> | undefined;
  return read && (() => decision ??= read());
}
