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
