import { z } from "zod";
import { edgeRequestIdHeader, requestCorrelationId, requestCorrelationIdHeader } from "@tudomacae/www-origin-routing/contract";
import { authenticationNetworkHeaders } from "./clientNetwork";
import { readBoundedForm, readBoundedJson } from "@/lib/sameOriginMutation";
import { configuredAuthenticationClient } from "@tudomacae/authentication-client/server";

function emptyResponse(status: number) {
  return new Response(null, {
    status,
    headers: { "cache-control": "private, no-store" },
  });
}

function requestIdOf(request: Request) {
  const suppliedId = request.headers.get("x-request-id");
  return suppliedId && /^[a-f\d-]{36}$/i.test(suppliedId)
    ? suppliedId
    : crypto.randomUUID();
}

/** OAuth clients call these from their own servers: no browser origin, no session cookie. */
const machinePaths = new Set(["/api/auth/oauth2/register", "/api/auth/oauth2/token", "/api/auth/oauth2/revoke"]);

function isAllowedOrigin(request: Request, url: URL) {
  if (request.method === "GET" || machinePaths.has(url.pathname)) return true;
  const origin = request.headers.get("origin");
  return origin === url.origin || origin === process.env.PUBLIC_APP_ORIGIN;
}

async function forwardedHeaders(request: Request, requestId: string, correlationId: string) {
  const headers = await authenticationNetworkHeaders(request.headers);
  headers.set("x-request-id", requestId);
  headers.set(requestCorrelationIdHeader, correlationId);
  const cookie = request.headers.get("cookie");
  if (cookie) headers.set("cookie", cookie);
  // OAuth answers a JSON caller with JSON and a navigating browser with a redirect.
  const accept = request.headers.get("accept");
  if (accept) headers.set("accept", accept);
  const clientAuthorization = request.headers.get("authorization");
  if (clientAuthorization && machinePaths.has(new URL(request.url).pathname)) headers.set("authorization", clientAuthorization);
  return headers;
}

/** Token and revocation requests are form-encoded; every other mutation is JSON. */
async function forwardedBody(request: Request) {
  if (request.method === "GET") return {};
  const form = await readBoundedForm(request);
  if (form !== null) return { form };
  const body = await readBoundedJson(request);
  return body === null ? null : { body };
}

function proxiedResponse(response: Response) {
  const responseHeaders = new Headers(response.headers);
  // Fetch decodes the upstream body; its wire encoding and length no longer apply.
  responseHeaders.delete("content-encoding");
  responseHeaders.delete("content-length");
  responseHeaders.set("cache-control", "private, no-store");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: responseHeaders,
  });
}

async function forwardAuthenticationRequest(request: Request, requestId: string, correlationId: string) {
  const url = new URL(request.url);
  if (!isAllowedOrigin(request, url)) return emptyResponse(403);
  const headers = await forwardedHeaders(request, requestId, correlationId);
  const body = await forwardedBody(request);
  if (body === null) return emptyResponse(400);
  const response = await configuredAuthenticationClient().request(
    url.pathname + url.search,
    { headers, method: request.method, forwardUnavailable: true, ...body },
  );
  return (await navigationResponse(request, url, response)) ?? proxiedResponse(response);
}

const authorizationRedirect = z.object({ redirect: z.literal(true), url: z.string() });

/**
 * Better Auth answers a request it believes came from `fetch` with JSON. The
 * server-side fetch to the authority marks every request that way, so a browser
 * navigating to authorize receives the redirect as a 302 here.
 */
async function navigationResponse(request: Request, url: URL, response: Response) {
  if (url.pathname !== "/api/auth/oauth2/authorize" || request.headers.get("accept")?.includes("application/json")) return undefined;
  if (!response.headers.get("content-type")?.includes("application/json")) return undefined;
  const target = authorizationRedirect.safeParse(await response.clone().json().catch(() => undefined));
  if (!target.success) return undefined;
  return new Response(null, { status: 302, headers: { "location": target.data.url, "cache-control": "private, no-store" } });
}

function proxyRoute(pathname: string) {
  if (pathname.startsWith("/api/trpc/")) return "/api/trpc/:procedure";
  if (pathname.startsWith("/api/auth/")) return "/api/auth/:operation";
  return pathname;
}

function reportProxyFailure(request: Request, error: unknown, requestId: string, correlationId: string) {
  console.error(JSON.stringify({
    event: "authentication.proxy.failed",
    service: process.env.K_SERVICE ?? "next",
    environment: process.env.NEXT_PUBLIC_APP_ENV ?? process.env.NODE_ENV,
    release: process.env.K_REVISION ?? process.env.GITHUB_SHA ?? "unknown",
    outcome: "failed",
    failureCategory: error instanceof TypeError ? "type_error" : "dependency_or_runtime",
    route: proxyRoute(new URL(request.url).pathname),
    requestId, correlationId,
    statusClass: "5xx",
  }));
}

export async function proxyAuthenticationRequest(request: Request) {
  const requestId = requestIdOf(request);
  const correlationId = requestCorrelationId(request.headers.get(edgeRequestIdHeader)) ?? requestId;
  try {
    return await forwardAuthenticationRequest(request, requestId, correlationId);
  }
  catch (error) {
    reportProxyFailure(request, error, requestId, correlationId);
    return Response.json(
      { error: "Não foi possível acessar sua conta. Tente novamente." },
      { status: 503, headers: { "cache-control": "private, no-store", "x-request-id": requestId, [requestCorrelationIdHeader]: correlationId, "x-auth-error-reported": "1" } },
    );
  }
}

/**
 * Forwards the MCP endpoint and OAuth discovery to the authority. They are
 * bearer-authenticated or public, so the session cookie never travels with them.
 */
export async function proxyMachineRequest(request: Request, path: string) {
  const requestId = requestIdOf(request);
  const correlationId = requestCorrelationId(request.headers.get(edgeRequestIdHeader)) ?? requestId;
  try {
    const headers = new Headers({ "x-request-id": requestId, [requestCorrelationIdHeader]: correlationId });
    for (const name of ["accept", "authorization"]) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
    const body = request.method === "POST" ? await readBoundedJson(request) : undefined;
    if (body === null) return emptyResponse(400);
    const response = await configuredAuthenticationClient().request(path, {
      headers, method: request.method, forwardUnavailable: true, ...(body === undefined ? {} : { body }),
    });
    return proxiedResponse(response);
  }
  catch (error) {
    reportProxyFailure(request, error, requestId, correlationId);
    return Response.json({ error: "unavailable" }, { status: 503, headers: { "cache-control": "private, no-store", "x-request-id": requestId } });
  }
}
