interface Fetcher {
  fetch(request: Request): Promise<Response>;
}

// Calls to an origin with a `WebRenderer` service binding travel through the binding:
// only a Worker that binds the entrypoint can call it, so the binding proves the caller (ADR 0046).

const boundOrigins = [
  { originVariable: "AUTHENTICATION_API_URL", binding: "API" },
  { originVariable: "SITE_SEARCH_URL", binding: "SITE_SEARCH" },
] as const;

function requestUrl(input: RequestInfo | URL) {
  if (typeof input === "string") return input;
  return input instanceof URL ? input.href : input.url;
}

function boundFetcher(environment: Record<string, unknown>, url: string) {
  const origin = URL.parse(url)?.origin;
  for (const { originVariable, binding } of boundOrigins) {
    const configured = environment[originVariable];
    const fetcher = environment[binding] as Fetcher | undefined;
    if (fetcher && typeof configured === "string" && URL.parse(configured)?.origin === origin) return fetcher;
  }
  return undefined;
}

export function routeOutboundFetch(original: typeof fetch, environment: Record<string, unknown>): typeof fetch {
  return async (input, init) => {
    const fetcher = boundFetcher(environment, requestUrl(input));
    if (!fetcher) return original(input, init);
    return fetcher.fetch(new Request(input, init));
  };
}
