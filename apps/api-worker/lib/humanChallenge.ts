import { eventOrigin } from "./eventOrigin";

const humanChallengeHeader = "x-turnstile-token";

const maximumTokenLength = 2048;

// Each widget embed sends its own action; a token minted for login cannot open sign-up.
const challengedActions = new Map([
  ["/sign-up/email", "signup"],
  ["/sign-in/email", "login"],
  ["/request-password-reset", "password-reset"],
  // Not an authentication route: the report form checks the same way.
  ["/report-content", "report"],
]);

export type HumanChallengeEnv = Env & {
  TURNSTILE_SECRET?: string;
  /** Worker secret a production journey presents instead of a Turnstile token. */
  SYNTHETIC_JOURNEY_TOKEN?: string;
};

// A journey creates and signs in to its own account; it never resets a password.
const syntheticJourneyPaths = new Set(["/sign-up/email", "/sign-in/email"]);
/** The production journey's fixed administrator; no account or session carries it. */
export const syntheticJourneyActorId = "synthetic-journey";
// Mail to this domain lands in the test mailbox, never in a person's inbox.
export const syntheticJourneyDomain = "@tests.tudomacae.com.br";

export function isSyntheticJourneyEmail(email: unknown): email is string {
  return typeof email === "string" && email.toLowerCase().endsWith(syntheticJourneyDomain);
}

export async function sameSecret(presented: string, expected: string) {
  // Comparing digests keeps the comparison constant-time and independent of length.
  const digest = (value: string) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)).then(bytes => new Uint8Array(bytes));
  const [left, right] = await Promise.all([digest(presented), digest(expected)]);
  return left.reduce((difference, byte, index) => difference | (byte ^ right[index]!), 0) === 0;
}

/**
 * Admits sign-up and sign-in without Turnstile only for a test-domain account whose
 * request carries the SYNTHETIC_JOURNEY_TOKEN secret. Without the secret configured it
 * admits nothing; removing or rotating the secret ends the bypass.
 */
export async function admitsSyntheticJourney(
  path: string,
  headers: Headers,
  email: unknown,
  env: Pick<HumanChallengeEnv, "SYNTHETIC_JOURNEY_TOKEN">,
) {
  const token = presentedToken(headers);
  if (!syntheticJourneyPaths.has(path) || !token || !env.SYNTHETIC_JOURNEY_TOKEN) return false;
  if (!isSyntheticJourneyEmail(email)) return false;
  return sameSecret(token, env.SYNTHETIC_JOURNEY_TOKEN);
}

/** Why verification itself could not decide; a bot's token never produces one. */
export type HumanChallengeUnavailable = "configuration" | "network" | "timeout" | "http_status" | "invalid_response";

export class HumanChallengeVerificationUnavailable extends Error {
  constructor(readonly category: HumanChallengeUnavailable, readonly status?: number) {
    super("Human challenge verification unavailable");
  }
}

export type HumanChallengeVerdict = { "success": boolean; "action"?: string; "hostname"?: string; "error-codes"?: string[] };
/** Judges a token with the provider; throws HumanChallengeVerificationUnavailable when it cannot. */
export type HumanChallengeVerifier = (secret: string, token: string) => Promise<HumanChallengeVerdict>;

function presentedToken(headers: Headers) {
  const token = headers.get(humanChallengeHeader);
  return token && token.length <= maximumTokenLength ? token : undefined;
}

type RefusalEnv = Pick<HumanChallengeEnv, "WORKERS_ENVIRONMENT" | "CF_VERSION_METADATA">;

/** Without this event a broken widget shows only as missing submissions. Never the token, the person or the values siteverify echoes back. */
function logRefusal(env: RefusalEnv, route: string, headers: Headers, reason: string, errorCodes: string[] = []) {
  console.info(JSON.stringify({ event: "human_challenge.refused", ...eventOrigin(env), outcome: "refused", route, reason, errorCodes, correlationId: headers.get("x-request-id") }));
}

function mismatch(result: HumanChallengeVerdict, action: string, hostname: string) {
  if (!result.success) return "rejected";
  if (result.action !== action) return "action";
  return result.hostname === hostname ? undefined : "hostname";
}

/**
 * Admits a challenged path only with a Turnstile token whose action and
 * hostname match. TURNSTILE_ENFORCEMENT=off is the emergency switch; any other value,
 * including absence, enforces, and a missing secret or verifier, or a verifier that
 * cannot decide, refuses. Refusals that block every person, not just bots, go to
 * reportUnavailable. A token solved for another action or host (e.g. localhost, also a
 * widget domain) is an ordinary refusal, which is logged.
 */
export async function admitsHumanChallenge(
  path: string,
  headers: Headers,
  env: Pick<HumanChallengeEnv, "TURNSTILE_ENFORCEMENT" | "TURNSTILE_SECRET" | "PUBLIC_APP_ORIGIN"> & RefusalEnv,
  verify: HumanChallengeVerifier | undefined,
  reportUnavailable: (category: HumanChallengeUnavailable, status?: number) => void,
) {
  const expectedAction = challengedActions.get(path);
  if (expectedAction === undefined || env.TURNSTILE_ENFORCEMENT === "off") return true;
  const token = presentedToken(headers);
  if (!token) {
    logRefusal(env, path, headers, "missing_token");
    return false;
  }
  try {
    if (!env.TURNSTILE_SECRET || !verify) throw new HumanChallengeVerificationUnavailable("configuration");
    const result = await verify(env.TURNSTILE_SECRET, token);
    const reason = mismatch(result, expectedAction, new URL(env.PUBLIC_APP_ORIGIN).hostname);
    if (reason) logRefusal(env, path, headers, reason, result["error-codes"]);
    return !reason;
  }
  catch (error) {
    if (error instanceof HumanChallengeVerificationUnavailable) reportUnavailable(error.category, error.status);
    return false;
  }
}
