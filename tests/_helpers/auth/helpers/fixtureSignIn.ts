import { createHash } from "node:crypto";

/**
 * Headers that make a fixture sign-in count as its own client in the API Worker's network limit.
 *
 * Without them every fixture and browser sign-in shares the loopback address, whose limit
 * (100 attempts, reset only after 10 s without one) parallel workers exhaust. The address is
 * derived from the account in the IPv6 documentation range and is asserted with the fixture's
 * service token, as the deployed app forwards its visitor's address.
 */
export function fixtureSignInHeaders(email: string): Headers {
  const token = process.env.AUTHENTICATION_TEST_SERVICE_TOKEN;
  if (!token) throw new Error("Fixture service token missing");
  const digest = createHash("sha256").update(email.toLowerCase()).digest("hex");
  return new Headers({
    "authorization": `Bearer ${token}`,
    "x-authentication-client-ip": `2001:db8::${digest.slice(0, 4)}:${digest.slice(4, 8)}`,
  });
}
