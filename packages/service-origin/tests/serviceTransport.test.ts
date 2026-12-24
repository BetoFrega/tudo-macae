import { afterEach, describe, expect, it, vi } from "vitest";
import { createServiceTransport } from "../index";

const origins = { origin: "https://api.example.com", publicOrigin: "https://www.example.com/anuncios" };

describe("createServiceTransport", () => {
  afterEach(() => vi.restoreAllMocks());

  it("calls the configured origin without following redirects or reading a cache", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response("ok"));
    const { send } = createServiceTransport({ ...origins, request }, "invalid");

    await send("/api/read?input=1", { method: "GET" });
    await send("/api/write", { method: "POST", body: "{}" }, 30_000);

    expect(request.mock.calls.map(([url]) => String(url))).toEqual(["https://api.example.com/api/read?input=1", "https://api.example.com/api/write"]);
    expect(request.mock.calls[1]![1]).toMatchObject({ method: "POST", body: "{}", cache: "no-store", redirect: "manual", signal: expect.any(AbortSignal) as AbortSignal });
    expect(timeout.mock.calls).toEqual([[5_000], [30_000]]);
  });

  it("calls the request function without a receiver, as workerd requires of fetch", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response());

    await createServiceTransport({ ...origins, request }, "invalid").send("/", {});

    expect(request.mock.contexts).toEqual([undefined]);
  });

  it("sends the app origin and, only for a session, its encoded cookie", () => {
    const { publicOrigin, sessionHeaders } = createServiceTransport(origins, "invalid");

    expect(publicOrigin).toBe("https://www.example.com");
    expect(Object.fromEntries(sessionHeaders("a;b", { "content-type": "application/json" }))).toEqual({ "origin": publicOrigin, "cookie": "session=a%3Bb", "content-type": "application/json" });
    expect(sessionHeaders(undefined).has("cookie")).toBe(false);
  });

  it("refuses an invalid origin", () => {
    expect(() => createServiceTransport({ ...origins, origin: "http://api.example.com" }, "invalid")).toThrow(new TypeError("invalid"));
  });
});
