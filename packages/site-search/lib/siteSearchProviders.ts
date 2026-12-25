import type { SiteSearchChunk, SiteSearchFailure, SiteSearchProvider, SiteSearchProviderReply } from "./siteSearch";

type Fetch = typeof globalThis.fetch;

const loopbackHosts = new Set(["127.0.0.1", "localhost", "[::1]"]);
// Workers reject `redirect: "error"`; with "manual" a redirect fails the `ok` checks instead of being followed.
const redirect = "manual";

/** HTTPS in every deployed runtime; a loopback origin is a local provider the machine itself serves. */
function endpoint(origin: string | undefined, path: string) {
  if (!origin) return undefined;
  let url: URL;
  try {
    url = new URL(path, origin);
  }
  catch {
    return undefined;
  }
  const loopback = url.protocol === "http:" && loopbackHosts.has(url.hostname);
  if (url.protocol !== "https:" && !loopback) return undefined;
  return url;
}

function isChunk(value: unknown): value is SiteSearchChunk {
  if (typeof value !== "object" || value === null) return false;
  const chunk = value as Record<string, unknown>;
  return typeof chunk.key === "string"
    && typeof chunk.text === "string"
    && (chunk.title === undefined || typeof chunk.title === "string");
}

function requestHeaders(correlationId: string | undefined) {
  const headers = new Headers({ "content-type": "application/json" });
  if (correlationId) headers.set("x-request-id", correlationId);
  return headers;
}

function isTimeout(error: unknown) {
  return error instanceof DOMException && error.name === "TimeoutError";
}

function providerDuration(durationMs: unknown) {
  return typeof durationMs === "number" && Number.isFinite(durationMs)
    ? { providerDurationMs: durationMs }
    : {};
}

interface WorkerDependencies {
  origin: string | undefined;
  fetch: Fetch;
  timeoutMs: number;
  correlationId?(): string | undefined;
}

const failureByStatus: Record<number, SiteSearchFailure> = { 429: "quota", 503: "unavailable" };

type Payload = Record<string, unknown> & { durationMs?: unknown };

/** One call to the search Worker: its JSON answer, or why there is none. */
async function callWorker(
  dependencies: WorkerDependencies,
  path: string,
  body: object,
  signal: AbortSignal,
): Promise<{ status: "ok"; payload: Payload } | { status: SiteSearchFailure }> {
  const target = endpoint(dependencies.origin, path);
  if (!target) return { status: "unavailable" };
  if (signal.aborted) return { status: "timeout" };
  let response: Response;
  try {
    response = await dependencies.fetch(target, {
      method: "POST",
      headers: requestHeaders(dependencies.correlationId?.()),
      body: JSON.stringify(body),
      cache: "no-store",
      redirect,
      signal,
    });
  }
  catch (error) {
    return { status: isTimeout(error) ? "timeout" : "unavailable" };
  }
  if (!response.ok) return { status: failureByStatus[response.status] ?? "provider-error" };
  try {
    return { status: "ok", payload: await response.json() as Payload };
  }
  catch (error) {
    return { status: isTimeout(error) ? "timeout" : "provider-error" };
  }
}

export function createSiteSearchWorkerProvider(dependencies: WorkerDependencies): SiteSearchProvider {
  // One instance serves one visitor search: its deadline starts at the first call
  // and also bounds the unfiltered retry of a filtered search.
  let deadline: AbortSignal | undefined;
  return {
    async search(query, types): Promise<SiteSearchProviderReply> {
      deadline ??= AbortSignal.timeout(dependencies.timeoutMs);
      const reply = await callWorker(dependencies, "/search", types ? { query, types } : { query }, deadline);
      if (reply.status !== "ok") return reply;
      const { chunks, durationMs } = reply.payload;
      if (!Array.isArray(chunks)) return { status: "provider-error" };
      return {
        status: "ok",
        chunks: chunks.filter(isChunk).map(({ key, title, text }) => ({
          key,
          text,
          ...(title === undefined ? {} : { title }),
        })),
        ...providerDuration(durationMs),
      };
    },
  };
}

export type BusinessTypeReply =
  | { status: "ok"; type?: string; providerDurationMs?: number }
  | { status: SiteSearchFailure };

/**
 * Asks which of `types` solves the need a visitor typed; none is an ordinary answer. It has its
 * own route because a Worker that lacks it answers 404, never a search result taken for a choice.
 */
export async function askBusinessType(
  dependencies: WorkerDependencies,
  need: string,
  types: ReadonlyArray<{ id: string; name: string }>,
): Promise<BusinessTypeReply> {
  const reply = await callWorker(dependencies, "/business-type", { need, types }, AbortSignal.timeout(dependencies.timeoutMs));
  if (reply.status !== "ok") return reply;
  const { type, durationMs } = reply.payload;
  if (type !== null && !types.some(option => option.id === type)) return { status: "provider-error" };
  return { status: "ok", ...(type === null ? {} : { type: type as string }), ...providerDuration(durationMs) };
}
