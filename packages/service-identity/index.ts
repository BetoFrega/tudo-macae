import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

export const googleServiceKeys: JWTVerifyGetKey = createRemoteJWKSet(
  new URL("https://www.googleapis.com/oauth2/v3/certs"),
  { timeoutDuration: 5_000 },
);

export interface ServiceIdentityExpectation {
  audience: string | undefined;
  serviceAccount: string | undefined;
}

/**
 * Accepts only a bearer Google ID token issued for `audience` to the verified
 * `serviceAccount`. A missing expectation, an oversized header or any verification
 * failure rejects.
 */
export async function isGoogleServiceIdentity(
  request: Request,
  expected: ServiceIdentityExpectation,
  keys: JWTVerifyGetKey = googleServiceKeys,
): Promise<boolean> {
  const authorization = request.headers.get("authorization") ?? "";
  if (!authorization.startsWith("Bearer ") || authorization.length > 8192
    || !expected.audience || !expected.serviceAccount) return false;
  try {
    const { payload } = await jwtVerify(authorization.slice(7), keys, {
      algorithms: ["RS256"],
      audience: expected.audience,
      issuer: ["https://accounts.google.com", "accounts.google.com"],
      requiredClaims: ["exp", "iat", "sub", "email"],
    });
    return payload.email === expected.serviceAccount && payload.email_verified === true;
  }
  catch {
    return false;
  }
}
