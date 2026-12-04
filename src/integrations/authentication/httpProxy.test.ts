import { afterEach, expect, test, vi } from "vitest";
import { proxyAuthenticationRequest, proxyMachineRequest } from "./httpProxy";
const ports = vi.hoisted(() => ({ network: vi.fn(), request: vi.fn() }));
vi.mock("./clientNetwork", () => ({ authenticationNetworkHeaders: ports.network }));
vi.mock("@tudomacae/authentication-client/server", () => ({ configuredAuthenticationClient: () => ({ request: ports.request }) }));
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});
test("reports pre-Worker forwarding failures once with private correlation and no sensitive details", async () => {
  ports.network.mockRejectedValue(new Error("private-token-and-ip"));
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const response = await proxyAuthenticationRequest(new Request("https://www.test/api/auth/get-session?token=private-query", {
    headers: { "x-request-id": "f49cbdfe-c571-4e83-bbd6-90a06fbe0001" },
  }));
  expect(response.status).toBe(503);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(response.headers.get("x-request-id")).toBe("f49cbdfe-c571-4e83-bbd6-90a06fbe0001");
  expect(log).toHaveBeenCalledTimes(1);
  expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({
    event: "authentication.proxy.failed", route: "/api/auth/:operation",
    requestId: response.headers.get("x-request-id"), outcome: "failed", statusClass: "5xx",
  });
  expect(log.mock.calls[0][0]).not.toContain("private-");
  expect(ports.request).not.toHaveBeenCalled();
});

test("forwards Worker unavailability without duplicating operational errors", async () => {
  ports.network.mockResolvedValue(new Headers());
  ports.request.mockResolvedValue(Response.json({ error: "Unavailable" }, {
    status: 503, headers: { "x-authentication-protocol": "1", "x-request-id": "f49cbdfe-c571-4e83-bbd6-90a06fbe0002" },
  }));
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const response = await proxyAuthenticationRequest(new Request("https://www.test/api/auth/get-session"));
  expect(response.status).toBe(503);
  expect(response.headers.get("x-request-id")).toBe("f49cbdfe-c571-4e83-bbd6-90a06fbe0002");
  expect(log).not.toHaveBeenCalled();
  expect(ports.request).toHaveBeenCalledWith("/api/auth/get-session", expect.objectContaining({ forwardUnavailable: true }));
});

test("forwards immutable upstream headers without turning the response into a proxy failure", async () => {
  ports.network.mockResolvedValue(new Headers());
  const upstream = Response.redirect("https://www.test/minha-conta", 302);
  expect(() => upstream.headers.set("cache-control", "private")).toThrow(TypeError);
  ports.request.mockResolvedValue(upstream);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const response = await proxyAuthenticationRequest(new Request("https://www.test/api/auth/get-session"));
  expect(response.status).toBe(302);
  expect(response.headers.get("location")).toBe("https://www.test/minha-conta");
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(log).not.toHaveBeenCalled();
});

test("forwards an OAuth token request from a client server as a form, with its own client credentials", async () => {
  ports.network.mockResolvedValue(new Headers());
  ports.request.mockResolvedValue(Response.json({ access_token: "token" }, { headers: { "x-authentication-protocol": "1" } }));
  const response = await proxyAuthenticationRequest(new Request("https://www.test/api/auth/oauth2/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "authorization": "Basic Y2xpZW50OnNlZ3JlZG8=" },
    body: "grant_type=authorization_code&code=abc",
  }));
  expect(response.status).toBe(200);
  const [, options] = ports.request.mock.calls[0];
  expect(options).toMatchObject({ method: "POST", form: "grant_type=authorization_code&code=abc" });
  expect(options.headers.get("authorization")).toBe("Basic Y2xpZW50OnNlZ3JlZG8=");
});

test("still refuses a browser mutation from another origin and ignores its authorization header", async () => {
  ports.network.mockResolvedValue(new Headers());
  ports.request.mockResolvedValue(Response.json({}, { headers: { "x-authentication-protocol": "1" } }));
  const refused = await proxyAuthenticationRequest(new Request("https://www.test/api/auth/oauth2/consent", {
    method: "POST", headers: { "content-type": "application/json", "origin": "https://evil.test" }, body: "{}",
  }));
  expect(refused.status).toBe(403);
  await proxyAuthenticationRequest(new Request("https://www.test/api/auth/oauth2/consent", {
    method: "POST", headers: { "content-type": "application/json", "origin": "https://www.test", "authorization": "Bearer forjado" }, body: "{}",
  }));
  expect(ports.request.mock.calls[0][1].headers.get("authorization")).toBeNull();
});

test("forwards the MCP endpoint with the bearer token and never the session cookie", async () => {
  ports.request.mockResolvedValue(Response.json({ jsonrpc: "2.0", id: 1, result: {} }, { headers: { "x-authentication-protocol": "1" } }));
  const response = await proxyMachineRequest(new Request("https://www.test/api/mcp", {
    method: "POST", headers: { "content-type": "application/json", "authorization": "Bearer acesso", "cookie": "session=privada" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
  }), "/api/mcp");
  expect(response.status).toBe(200);
  const [path, options] = ports.request.mock.calls[0];
  expect(path).toBe("/api/mcp");
  expect(options.body).toEqual({ jsonrpc: "2.0", id: 1, method: "ping" });
  expect(options.headers.get("authorization")).toBe("Bearer acesso");
  expect(options.headers.get("cookie")).toBeNull();
});

test("a browser navigating to authorize receives the authority's redirect as a 302, a JSON caller keeps the JSON", async () => {
  ports.network.mockResolvedValue(new Headers());
  const answer = () => Response.json({ redirect: true, url: "/conectar?client_id=claude" }, { headers: { "x-authentication-protocol": "1" } });
  ports.request.mockResolvedValueOnce(answer()).mockResolvedValueOnce(answer());
  const navigation = await proxyAuthenticationRequest(new Request("https://www.test/api/auth/oauth2/authorize?client_id=claude", { headers: { accept: "text/html" } }));
  expect(navigation.status).toBe(302);
  expect(navigation.headers.get("location")).toBe("/conectar?client_id=claude");
  const fetched = await proxyAuthenticationRequest(new Request("https://www.test/api/auth/oauth2/authorize?client_id=claude", { headers: { accept: "application/json" } }));
  expect(await fetched.json()).toEqual({ redirect: true, url: "/conectar?client_id=claude" });
});
