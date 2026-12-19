import { afterEach, expect, test, vi } from "vitest";
import { authenticationNetworkHeaders } from "./clientNetwork";
const ports = vi.hoisted(() => ({ headers: vi.fn() }));
vi.mock("next/headers", () => ({ headers: ports.headers }));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});
function webWorker() {
  vi.stubEnv("FORWARD_CLIENT_ADDRESS", "1");
}
test("forwards only the edge address, discarding browser assertions", async () => {
  webWorker();
  const result = await authenticationNetworkHeaders(new Headers({
    "cf-connecting-ip": "203.0.113.4", "x-authentication-client-ip": "203.0.113.99",
    "x-forwarded-for": "203.0.113.98", "authorization": "Bearer browser-forged",
  }));
  expect([...result.entries()]).toEqual([["x-authentication-client-ip", "203.0.113.4"]]);
});
test("server actions read the current request and refuse missing or malformed edge addresses", async () => {
  webWorker();
  ports.headers.mockResolvedValue(new Headers({ "cf-connecting-ip": "2001:db8::4" }));
  expect((await authenticationNetworkHeaders()).get("x-authentication-client-ip")).toBe("2001:db8::4");
  await expect(authenticationNetworkHeaders(new Headers())).rejects.toThrow();
  await expect(authenticationNetworkHeaders(new Headers({ "cf-connecting-ip": "spoofed" }))).rejects.toThrow();
});
test("disposable local environments forward nothing", async () => {
  vi.stubEnv("FORWARD_CLIENT_ADDRESS", undefined);
  vi.stubEnv("NEXT_PUBLIC_APP_ENV", "test");
  expect([...(await authenticationNetworkHeaders()).entries()]).toEqual([]);
  expect(ports.headers).not.toHaveBeenCalled();
});
