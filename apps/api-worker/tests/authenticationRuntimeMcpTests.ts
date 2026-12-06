import { expect, test } from "vitest";
import z from "zod";
import { SignJWT, generateKeyPair } from "jose";
import { createClassifiedsClient } from "@tudomacae/classifieds-client/client";
import type { Miniflare } from "miniflare";
import { start, classifiedsDatabase, authenticationDatabase, serviceToken } from "./authenticationRuntimeHarness";

const origin = "http://authentication.test";
const resource = `${origin}/api/mcp`;
const callback = "https://claude.ai/api/mcp/auth_callback";
/** Miniflare's client marks every request as a CORS fetch, so Better Auth answers a redirect as JSON instead of 302. */
async function redirectTarget(response: { headers: { get(name: string): string | null }; json(): Promise<unknown> }) {
  const location = response.headers.get("location") ?? z.object({ url: z.string() }).parse(await response.json()).url;
  return new URL(location, origin);
}

async function signUp(worker: Miniflare, email: string, admin: boolean) {
  const created = await worker.dispatchFetch(`${origin}/api/auth/sign-up/email`, { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify({ email, password: "abc123" }) });
  const uid = z.object({ user: z.object({ id: z.string() }) }).parse(await created.json()).user.id;
  if (admin) await (await authenticationDatabase()).prepare("UPDATE user SET claims=? WHERE id=?").bind(JSON.stringify({ admin: true }), uid).run();
  return created.headers.getSetCookie().find(item => item.startsWith("session="))!.split(";")[0]!;
}

async function pkce() {
  const verifier = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/[+/=]/g, "x");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const challenge = btoa(String.fromCharCode(...digest)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  return { verifier, challenge };
}

/** Runs the connector's path: discovery, registration, consent by the signed-in person and the code exchange. */
async function connect(worker: Miniflare, cookie: string) {
  const unauthenticated = await worker.dispatchFetch(resource, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  expect(unauthenticated.status).toBe(401);
  const challenge = unauthenticated.headers.get("www-authenticate");
  expect(challenge).toContain(`resource_metadata="${origin}/.well-known/oauth-protected-resource/api/mcp"`);
  const metadata = await (await worker.dispatchFetch(`${origin}/.well-known/oauth-protected-resource/api/mcp`)).json();
  expect(metadata).toMatchObject({ resource, authorization_servers: [`${origin}/api/auth`] });
  const server = z.object({ authorization_endpoint: z.string(), token_endpoint: z.string(), registration_endpoint: z.string() })
    .parse(await (await worker.dispatchFetch(`${origin}/api/auth/.well-known/oauth-authorization-server`)).json());
  // The web runtime's identity token may travel with the request; it never counts as client credentials.
  const registered = await worker.dispatchFetch(server.registration_endpoint, { method: "POST", headers: { "content-type": "application/json", "authorization": `Bearer ${await serviceToken()}` },
    body: JSON.stringify({ client_name: "Claude", redirect_uris: [callback], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }) });
  expect(registered.status).toBe(201);
  const client = z.object({ client_id: z.string() }).parse(await registered.json());
  const { verifier, challenge: codeChallenge } = await pkce();
  const authorize = new URL(server.authorization_endpoint);
  for (const [name, value] of Object.entries({ response_type: "code", client_id: client.client_id, redirect_uri: callback, code_challenge: codeChallenge, code_challenge_method: "S256", state: "estado", resource, scope: "offline_access" }))
    authorize.searchParams.set(name, value);
  const anonymous = await worker.dispatchFetch(authorize.href, { redirect: "manual" });
  expect((await redirectTarget(anonymous)).pathname).toBe("/conectar");
  const signedIn = await worker.dispatchFetch(authorize.href, { redirect: "manual", headers: { cookie } });
  const consentPage = await redirectTarget(signedIn);
  expect(consentPage.pathname).toBe("/conectar/permitir");
  const consent = await worker.dispatchFetch(`${origin}/api/auth/oauth2/consent`, { method: "POST", headers: { "content-type": "application/json", origin, cookie },
    body: JSON.stringify({ accept: true, oauth_query: consentPage.search.slice(1) }) });
  expect(consent.status).toBe(200);
  const redirect = new URL(z.object({ url: z.string() }).parse(await consent.json()).url);
  expect(`${redirect.origin}${redirect.pathname}`).toBe(callback);
  expect(redirect.searchParams.get("state")).toBe("estado");
  const token = await worker.dispatchFetch(server.token_endpoint, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code: redirect.searchParams.get("code")!, redirect_uri: callback, client_id: client.client_id, code_verifier: verifier, resource }).toString() });
  expect(token.status).toBe(200);
  const issued = z.object({ access_token: z.string(), refresh_token: z.string() }).parse(await token.json());
  // The connector stays connected past the access token's hour by refreshing it.
  const refreshed = await worker.dispatchFetch(server.token_endpoint, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: issued.refresh_token, client_id: client.client_id, resource }).toString() });
  expect(refreshed.status).toBe(200);
  return z.object({ access_token: z.string() }).parse(await refreshed.json()).access_token;
}

function mcp(worker: Miniflare, accessToken: string) {
  let id = 0;
  return async (method: string, params?: Record<string, unknown>) => {
    const response = await worker.dispatchFetch(resource, { method: "POST",
      headers: { "content-type": "application/json", "accept": "application/json, text/event-stream", "authorization": `Bearer ${accessToken}`, "x-request-id": crypto.randomUUID() },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, ...(params ? { params } : {}) }) });
    return { response, body: await response.json() as { result?: { structuredContent?: Record<string, unknown>; content?: { text: string }[]; isError?: boolean }; error?: unknown } };
  };
}

async function seedActivityArea(worker: Miniflare, cookie: string) {
  const client = createClassifiedsClient({ origin, publicOrigin: origin, allowLocal: true, request: async (input, options) => {
    const result = await worker.dispatchFetch(String(input), { method: options?.method, headers: Object.fromEntries(new Headers(options?.headers).entries()), ...(typeof options?.body === "string" ? { body: options.body } : {}) });
    return new Response(await result.text(), { status: result.status, headers: Object.fromEntries(result.headers.entries()) });
  } });
  const credential = { session: decodeURIComponent(cookie.slice("session=".length)) };
  const category = await client.write<{ record: { id: string } }>("categories.create", { name: "Imóveis", isActive: true, idempotencyKey: "category" }, credential);
  const subcategory = await client.write<{ record: { id: string } }>("subcategories.create", { categoryId: category.record.id, name: "Venda", isActive: true, idempotencyKey: "subcategory" }, credential);
  return { categoryId: category.record.id, subcategoryId: subcategory.record.id };
}

test("an administrator's Claude connector publishes a claimable Business with receipt, replay, duplicate refusal and audit", async () => {
  const worker = await start(true, true);
  const cookie = await signUp(worker, "admin@example.com", true);
  const area = await seedActivityArea(worker, cookie);
  const call = mcp(worker, await connect(worker, cookie));

  expect((await call("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "claude", version: "1" } })).body.result)
    .toMatchObject({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "tudo-macae" } });
  const tools = z.object({ tools: z.array(z.object({ name: z.string(), inputSchema: z.object({ properties: z.record(z.string(), z.unknown()) }) })) }).parse((await call("tools/list")).body.result).tools;
  expect(tools.map(tool => tool.name)).toEqual(["list_activity_areas", "find_business_duplicates", "create_claimable_business", "get_claimable_business"]);
  expect(Object.keys(tools[2]!.inputSchema.properties)).not.toContain("duplicateConfirmationToken");
  const areas = (await call("tools/call", { name: "list_activity_areas", arguments: {} })).body.result;
  expect(areas?.structuredContent).toBeUndefined();
  expect(JSON.parse(areas?.content?.[0]?.text ?? "null"))
    .toEqual([{ categoryId: area.categoryId, name: "Imóveis", subcategories: [{ subcategoryId: area.subcategoryId, name: "Venda" }] }]);

  const business = { title: "Portugal Imobiliária", description: "Imobiliária na Cancela Preta.", contacts: [{ number: "22999274196", isWhatsapp: true }],
    activityAreas: [area], sourceUrl: "https://www.portugalimobiliaria.com.br/imoveis/a-venda/macae", idempotencyKey: "lote-1-portugal" };
  const created = await call("tools/call", { name: "create_claimable_business", arguments: business });
  expect(created.body.result).toMatchObject({ isError: false, structuredContent: { outcome: "created", replayed: false, revision: 1 } });
  expect(JSON.parse(created.response.headers.get("x-classifieds-activity-areas")!)).toEqual([area]);
  const receipt = z.object({ profileId: z.string(), path: z.string() }).parse(created.body.result?.structuredContent);
  expect(receipt.path).toBe(`/negocio/${receipt.profileId}/portugal-imobiliaria`);

  const replay = await call("tools/call", { name: "create_claimable_business", arguments: business });
  expect(replay.body.result).toMatchObject({ isError: false, structuredContent: { outcome: "created", replayed: true, profileId: receipt.profileId } });

  const duplicate = await call("tools/call", { name: "create_claimable_business", arguments: { ...business, idempotencyKey: "lote-1-portugal-de-novo" } });
  expect(duplicate.body.result).toMatchObject({ isError: true, structuredContent: { code: "possibleDuplicate", details: { candidates: [{ id: receipt.profileId }] } } });
  const forged = await call("tools/call", { name: "create_claimable_business", arguments: { ...business, idempotencyKey: "forjado", duplicateConfirmationToken: "token" } });
  expect(forged.body.result).toMatchObject({ isError: true, structuredContent: { error: "ValidationError" } });

  expect((await call("tools/call", { name: "get_claimable_business", arguments: { id: receipt.profileId } })).body.result?.structuredContent).toMatchObject({
    title: business.title, contacts: business.contacts, activityAreas: [area], source: { url: business.sourceUrl },
  });
  const audits = (await (await classifiedsDatabase()).prepare("SELECT body FROM classifieds_records WHERE kind = 'audit'").all<{ body: string }>()).results.map(row => JSON.parse(row.body) as Record<string, unknown>);
  expect(audits.filter(audit => audit.profileId === receipt.profileId)).toEqual([expect.objectContaining({ channel: "mcp", operation: "create", outcome: "created" })]);
});

test("the MCP endpoint refuses missing, foreign-issuer and non-administrator credentials", async () => {
  const worker = await start(true, true);
  const { privateKey } = await generateKeyPair("EdDSA");
  const foreign = await new SignJWT({ scope: "offline_access" }).setProtectedHeader({ alg: "EdDSA", kid: "foreign" })
    .setIssuer("https://other-issuer.test").setAudience(resource).setSubject("someone").setIssuedAt().setExpirationTime("5m").sign(privateKey);
  for (const authorization of [undefined, `Bearer ${foreign}`, "Bearer forged"]) {
    const response = await worker.dispatchFetch(resource, { method: "POST", headers: { "content-type": "application/json", ...(authorization ? { authorization } : {}) },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain("resource_metadata=");
  }
  const member = await signUp(worker, "member@example.com", false);
  const response = await mcp(worker, await connect(worker, member))("tools/list");
  expect(response.response.status).toBe(403);
});
