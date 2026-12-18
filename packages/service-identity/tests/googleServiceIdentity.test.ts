import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTPayload } from "jose";
import { beforeAll, expect, test } from "vitest";
import { isGoogleServiceIdentity } from "@tudomacae/service-identity";

const expected = { audience: "https://service.example.test", serviceAccount: "caller@project.iam.gserviceaccount.com" };
let privateKey: CryptoKey;
let keys: ReturnType<typeof createLocalJWKSet>;

beforeAll(async () => {
  const pair = await generateKeyPair("RS256");
  privateKey = pair.privateKey;
  keys = createLocalJWKSet({ keys: [{ ...await exportJWK(pair.publicKey), kid: "test", alg: "RS256" }] });
});

async function token(overrides: JWTPayload = {}, issuer = "https://accounts.google.com") {
  return new SignJWT({ email: expected.serviceAccount, email_verified: true, ...overrides })
    .setProtectedHeader({ alg: "RS256", kid: "test" })
    .setIssuer(issuer).setAudience(expected.audience).setSubject("123")
    .setIssuedAt().setExpirationTime("5m")
    .sign(privateKey);
}

function request(authorization?: string) {
  return new Request("https://service.example.test/", authorization ? { headers: { authorization } } : {});
}

test("accepts the expected service account with a verified email", async () => {
  expect(await isGoogleServiceIdentity(request(`Bearer ${await token()}`), expected, keys)).toBe(true);
  expect(await isGoogleServiceIdentity(request(`Bearer ${await token({}, "accounts.google.com")}`), expected, keys)).toBe(true);
});

test("rejects another account, an unverified email or a wrong issuer", async () => {
  expect(await isGoogleServiceIdentity(request(`Bearer ${await token({ email: "other@project.iam.gserviceaccount.com" })}`), expected, keys)).toBe(false);
  expect(await isGoogleServiceIdentity(request(`Bearer ${await token({ email_verified: false })}`), expected, keys)).toBe(false);
  expect(await isGoogleServiceIdentity(request(`Bearer ${await token({}, "https://issuer.example.test")}`), expected, keys)).toBe(false);
});

test("rejects missing, malformed or oversized authorization", async () => {
  expect(await isGoogleServiceIdentity(request(), expected, keys)).toBe(false);
  expect(await isGoogleServiceIdentity(request(await token()), expected, keys)).toBe(false);
  expect(await isGoogleServiceIdentity(request(`Bearer ${"a".repeat(8192)}`), expected, keys)).toBe(false);
});

test("rejects when the expected audience or service account is not configured", async () => {
  const bearer = `Bearer ${await token()}`;
  expect(await isGoogleServiceIdentity(request(bearer), { ...expected, audience: undefined }, keys)).toBe(false);
  expect(await isGoogleServiceIdentity(request(bearer), { ...expected, serviceAccount: "" }, keys)).toBe(false);
});
