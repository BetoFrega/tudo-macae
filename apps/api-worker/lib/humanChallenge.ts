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

export type HumanChallengeVerdict = { success: boolean; action?: string; hostname?: string };
/** Judges a token with the provider; throws HumanChallengeVerificationUnavailable when it cannot. */
export type HumanChallengeVerifier = (secret: string, token: string) => Promise<HumanChallengeVerdict>;

function presentedToken(headers: Headers) {
  const token = headers.get(humanChallengeHeader);
  return token && token.length <= maximumTokenLength ? token : undefined;
}

/**
 * Admits a challenged path only with a Turnstile token whose action and
 * hostname match. TURNSTILE_ENFORCEMENT=off is the emergency switch; any other value,
 * including absence, enforces, and a missing secret or verifier, or a verifier that
 * cannot decide, refuses. Refusals that block every person, not just bots, go to
 * reportUnavailable. A token solved for another action or host (e.g. localhost, also a
 * widget domain) is an ordinary refusal.
 */
export async function admitsHumanChallenge(
  path: string,
  headers: Headers,
  env: Pick<HumanChallengeEnv, "TURNSTILE_ENFORCEMENT" | "TURNSTILE_SECRET" | "PUBLIC_APP_ORIGIN">,
  verify: HumanChallengeVerifier | undefined,
  reportUnavailable: (category: HumanChallengeUnavailable, status?: number) => void,
) {
  const expectedAction = challengedActions.get(path);
  if (expectedAction === undefined || env.TURNSTILE_ENFORCEMENT === "off") return true;
  const token = presentedToken(headers);
  if (!token) return false;
  try {
    if (!env.TURNSTILE_SECRET || !verify) throw new HumanChallengeVerificationUnavailable("configuration");
    const result = await verify(env.TURNSTILE_SECRET, token);
    return result.success
      && result.action === expectedAction
      && result.hostname === new URL(env.PUBLIC_APP_ORIGIN).hostname;
  }
  catch (error) {
    if (error instanceof HumanChallengeVerificationUnavailable) reportUnavailable(error.category, error.status);
    return false;
  }
}
