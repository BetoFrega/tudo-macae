import { NextResponse, type NextRequest } from "next/server";
import type { CanonicalLookup } from "@tudomacae/classifieds-client/canonical";
import { edgeRequestIdHeader, requestCorrelationId, requestCorrelationIdHeader } from "@tudomacae/www-origin-routing/contract";
import { homeMuralHeader } from "./integrations/advertiser-identity/homeMuralVisibility";
import { canonicalPageResponse, type NotFoundCopy } from "./proxyCanonicalPages";
import { isMcpHost } from "./proxyScope";
import { referralCookieMaxAgeSeconds, referralParameter, referrerIdFrom } from "@tudomacae/advertiser-identity/businessReferral";

/**
 * Loader for the canonical page lookup. Production imports it on demand, so
 * other routes never load the API Worker client; tests pass an in-memory replacement.
 */
interface ProxyDependencies {
  canonicalLookup: () => Promise<CanonicalLookup>;
  homeMuralReleased: (correlationId: string | undefined) => Promise<boolean>;
}

const genericNotFound: NotFoundCopy = { heading: "Página não encontrada", message: "O endereço pode estar errado, ou o conteúdo saiu do ar." };

function notFoundPage({ heading, message }: NotFoundCopy) {
  return `<!doctype html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${heading} | Tudo Macaé</title></head>
<body style="font-family:system-ui,sans-serif;max-width:40rem;margin:4rem auto;padding:0 1rem;line-height:1.5;color:#0b0a33">
<p><a href="/" style="color:#0000f5;font-weight:700;text-decoration:none">Tudo Macaé</a></p>
<h1>${heading}</h1>
<p>${message}</p>
<form action="/busca" method="get" role="search" style="display:flex;flex-wrap:wrap;gap:.5rem;align-items:end;margin:1.5rem 0">
<label for="q" style="flex-basis:100%">Procure o que você precisa:</label>
<input id="q" name="q" type="search" placeholder="Ex.: eletricista, bolo de aniversário" style="flex:1;min-width:12rem;min-height:2.75rem;padding:0 .75rem;font:inherit;border:1px solid #94a3b8;border-radius:.5rem">
<button type="submit" style="min-height:2.75rem;padding:0 1.25rem;font:inherit;font-weight:600;color:#fff;background:#0000f5;border:0;border-radius:.5rem">Buscar</button>
</form>
<ul style="padding-left:1.25rem">
<li><a href="/negocios">Ver o catálogo de negócios</a></li>
<li><a href="/">Ir para a página inicial do Tudo Macaé</a></li>
</ul>
</body>
</html>`;
}

/** The copy is fixed text from this module or the canonical page rules, never request input. */
function notFoundResponse(copy: NotFoundCopy = genericNotFound): Response {
  return new Response(notFoundPage(copy), {
    status: 404,
    headers: {
      "cache-control": "private, no-store",
      "content-type": "text/html; charset=utf-8",
      // The page links home; the requested URL, such as a search with `q`, must not travel as Referer.
      "referrer-policy": "origin",
    },
  });
}

function mcpNotFound(): Response {
  return Response.json(
    { error: "Rota não encontrada." },
    {
      status: 404,
      headers: {
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    },
  );
}

function userAgentPolicy(request: NextRequest) {
  // Next skips htmlLimitedBots when the User-Agent is empty. A neutral value
  // keeps metadata blocking without classifying the whole document as a bot.
  const articleDocument = /^\/noticia\/[^/]+\/(?!midias(?:\/|$))[^/]+\/?$/u
    .test(request.nextUrl.pathname);
  // HTML readers need blocking metadata; RSC navigation needs PPR shells.
  // Applying the HTML bot policy to RSC prefetches can cache a concrete sibling
  // page under a shared shell key. Session and router headers stay intact.
  const componentRequest = request.method === "GET" && request.headers.get("rsc") === "1";
  const missingUserAgent = !request.headers.get("user-agent")?.trim();
  const normalizeUserAgent = articleDocument && !componentRequest && missingUserAgent && ["GET", "HEAD"].includes(request.method);
  return { componentRequest, normalizeUserAgent };
}

function forwardedResponse(request: NextRequest, home: { muralReleased: boolean } | undefined): NextResponse {
  const { componentRequest, normalizeUserAgent } = userAgentPolicy(request);
  const headers = new Headers(request.headers);
  if (home) headers.set(homeMuralHeader, home.muralReleased ? "on" : "off");
  if (componentRequest) headers.delete("user-agent");
  if (normalizeUserAgent) {
    headers.set("user-agent", "UnknownPreviewClient");
  }
  return home || normalizeUserAgent || componentRequest
    ? NextResponse.next({ request: { headers } })
    : NextResponse.next();
}

/** Keeps the first valid referral a visitor follows. */
function rememberReferral(request: NextRequest, response: NextResponse, referrerId: string) {
  if (request.cookies.has(referralParameter)) return;
  response.cookies.set(referralParameter, referrerId, {
    maxAge: referralCookieMaxAgeSeconds, path: "/", httpOnly: true, sameSite: "lax", secure: request.nextUrl.protocol === "https:",
  });
}

/** The same root the request-error log records, so a Worker failure joins the page request. */
function pageCorrelationId({ headers }: NextRequest) {
  return requestCorrelationId(headers.get(edgeRequestIdHeader)) ?? requestCorrelationId(headers.get(requestCorrelationIdHeader));
}

export function createProxy(dependencies: ProxyDependencies) {
  return async function proxy(request: NextRequest): Promise<Response> {
    if (isMcpHost(request.headers.get("host") ?? request.nextUrl.hostname)) return mcpNotFound();

    const correlationId = pageCorrelationId(request);
    const canonical = await canonicalPageResponse(request, dependencies.canonicalLookup, notFoundResponse, correlationId);
    if (canonical) return canonical;
    const home = request.nextUrl.pathname === "/";
    const response = forwardedResponse(request, home ? { muralReleased: await dependencies.homeMuralReleased(correlationId) } : undefined);
    const referrerId = referrerIdFrom(request.nextUrl.searchParams.get(referralParameter));
    if (referrerId) rememberReferral(request, response, referrerId);
    // A referral page names the kept referrer and may set its cookie, so a shared cache must never replay it to someone else.
    if (home || referrerId || request.cookies.has("session")) {
      response.headers.set("cache-control", home ? "private, no-store, max-age=0, must-revalidate" : "private, no-store");
      response.headers.set("cdn-cache-control", "no-store");
    }
    return response;
  };
}
