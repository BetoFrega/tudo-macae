import { readBounded } from "./boundedStream";

function expectedHost(request: Request, forwardedHost: string | null): string | null {
  const hostHeader = request.headers.get("host");
  if (forwardedHost && hostHeader && forwardedHost !== hostHeader) return null;
  return forwardedHost || hostHeader;
}

/** Throws when the request URL or the forwarded values do not form a URL. */
function expectedOrigin(request: Request): URL | null {
  const forwardedHost = request.headers.get("x-forwarded-host");
  const forwardedProto = request.headers.get("x-forwarded-proto");
  if (forwardedHost?.includes(",") || forwardedProto?.includes(",")) return null;
  const host = expectedHost(request, forwardedHost);
  const protocol = forwardedProto || new URL(request.url).protocol.replace(/:$/u, "");
  if (!host || !protocol) return null;
  return new URL(`${protocol}://${host}`);
}

export function isSameOriginMutation(request: Request): boolean {
  const suppliedOrigin = request.headers.get("origin");
  if (!suppliedOrigin || suppliedOrigin === "null") return false;

  let origin: URL;
  let expected: URL | null;
  try {
    origin = new URL(suppliedOrigin);
    expected = expectedOrigin(request);
  }
  catch {
    return false;
  }
  if (!expected) return false;

  return origin.origin === expected.origin && suppliedOrigin === origin.origin;
}

const maxJsonBytes = 1024 * 1024;
const maxFormBytes = 64 * 1024;

function hasAcceptableJsonHeaders(request: Request): boolean {
  const contentType = request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (contentType !== "application/json") return false;
  const length = request.headers.get("content-length");
  return !length || (/^\d+$/u.test(length) && Number(length) <= maxJsonBytes);
}

/** Returns the body as text, or null when it is absent, too large or interrupted. */
async function readBoundedText(request: Request, maxBytes: number): Promise<string | null> {
  if (!request.body) return null;
  try {
    const bytes = await readBounded(request.body, maxBytes);
    return bytes && new TextDecoder().decode(bytes);
  }
  catch {
    return null;
  }
}

export async function readBoundedJson(request: Request): Promise<unknown | null> {
  if (!hasAcceptableJsonHeaders(request)) return null;
  const text = await readBoundedText(request, maxJsonBytes);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  }
  catch {
    return null;
  }
}

/** Reads an `application/x-www-form-urlencoded` body as text, or null when it is another type or too large. */
export async function readBoundedForm(request: Request): Promise<string | null> {
  const contentType = request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (contentType !== "application/x-www-form-urlencoded") return null;
  return readBoundedText(request, maxFormBytes);
}

export async function hasEmptyBody(request: Request): Promise<boolean> {
  const length = request.headers.get("content-length");
  if (length && length !== "0") return false;
  if (!request.body) return true;
  const reader = request.body.getReader();
  try {
    const first = await reader.read();
    if (!first.done) await reader.cancel();
    return first.done;
  }
  catch {
    return false;
  }
}
