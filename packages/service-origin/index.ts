const localHostnames = ["localhost", "127.0.0.1", "authentication.test"];

/**
 * The API Worker origin a client calls: a bare HTTPS origin, or plain HTTP to a local host when `allowLocal` is set.
 * Clients send the session cookie to this origin, so relaxing a check exposes that session.
 */
export function parseServiceOrigin(configuration: { origin: string; allowLocal?: boolean | undefined }, message: string) {
  const origin = new URL(configuration.origin);
  const local = configuration.allowLocal && localHostnames.includes(origin.hostname) && origin.protocol === "http:";
  if ((!local && origin.protocol !== "https:") || origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) throw new TypeError(message);
  return origin;
}

export interface ServiceConfiguration {
  origin: string;
  /** The app origin the Worker accepts on mutations. */
  publicOrigin: string;
  allowLocal?: boolean;
  request?: typeof fetch;
}

/** Calls to one API Worker. A redirect is returned, not followed, so the session cookie never leaves the configured origin. */
export function createServiceTransport(configuration: ServiceConfiguration, message: string) {
  const origin = parseServiceOrigin(configuration, message);
  const publicOrigin = new URL(configuration.publicOrigin).origin;
  return {
    publicOrigin,
    sessionHeaders(session: string | undefined, extra: Record<string, string> = {}) {
      const headers = new Headers({ origin: publicOrigin, ...extra });
      if (session) headers.set("cookie", `session=${encodeURIComponent(session)}`);
      return headers;
    },
    async send(path: string, init: RequestInit, timeout = 5_000) {
      // A plain call: workerd rejects the global fetch invoked as a method of `configuration` (Illegal invocation).
      return (configuration.request ?? fetch)(new URL(path, origin), { ...init, cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(timeout) });
    },
  };
}
