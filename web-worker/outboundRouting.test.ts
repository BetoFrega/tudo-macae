import { expect, test, vi } from "vitest";
import { routeOutboundFetch } from "./outboundRouting";

function setup() {
  const original = vi.fn<typeof fetch>().mockResolvedValue(new Response("network"));
  const api = { fetch: vi.fn<(request: Request) => Promise<Response>>().mockResolvedValue(new Response("api")) };
  const routed = routeOutboundFetch(original, {
    AUTHENTICATION_API_URL: "https://api.example",
    SITE_SEARCH_URL: "https://search.example",
    API: api,
  });
  return { original, api, routed };
}

test("sends calls to a bound origin through its binding", async () => {
  const { original, api, routed } = setup();
  await routed("https://api.example/api/trpc/session", { headers: { "x-request-id": "r1" } });
  const request = api.fetch.mock.calls[0]![0];
  expect(request.url).toBe("https://api.example/api/trpc/session");
  expect(request.headers.get("x-request-id")).toBe("r1");
  expect(original).not.toHaveBeenCalled();
});

test("leaves unbound origins on the network", async () => {
  const { original, api, routed } = setup();
  await routed("https://search.example/search", { method: "POST" });
  await routed(new URL("https://elsewhere.example/"));
  expect(original).toHaveBeenCalledTimes(2);
  expect(api.fetch).not.toHaveBeenCalled();
});

test("keeps a bearer token on a bound call", async () => {
  const { api, routed } = setup();
  await routed(new Request("https://api.example/x", { headers: { authorization: "Bearer user-supplied" } }));
  expect(api.fetch.mock.calls[0]![0].headers.get("authorization")).toBe("Bearer user-supplied");
});
