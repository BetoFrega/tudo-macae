type SearchParams = Record<string, string | string[] | undefined>;

/** Fields the authorization server adds when it signs the query for the login and consent pages. */
const signatureFields = new Set(["sig", "exp"]);

export function searchParamsOf(params: SearchParams) {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(params))
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) query.append(name, item);
  return query;
}

/**
 * The connector's original authorization request, without the signature the
 * server added. Requesting it again once signed in continues to consent.
 */
export function authorizationRestart(params: SearchParams) {
  const query = searchParamsOf(params);
  for (const name of [...query.keys()])
    if (signatureFields.has(name) || name.startsWith("ba_")) query.delete(name);
  return `/api/auth/oauth2/authorize?${query}`;
}

/** The host the code returns to: the only connector fact on the consent page the client cannot assert. */
export function redirectHost(params: SearchParams) {
  const redirect = searchParamsOf(params).get("redirect_uri");
  return redirect && URL.canParse(redirect) ? new URL(redirect).host : undefined;
}
