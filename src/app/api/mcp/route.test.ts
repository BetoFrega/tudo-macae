import { afterEach, expect, test, vi } from "vitest";
import { POST } from "./route";

const ports = vi.hoisted(() => ({ proxy: vi.fn(), invalidate: vi.fn() }));
vi.mock("@/integrations/authentication/httpProxy", () => ({ proxyMachineRequest: ports.proxy }));
vi.mock("@/features/advertiser-profile/actions/invalidateActivityAreaAdvertisers", () => ({ invalidateActivityAreaAdvertisers: ports.invalidate }));
afterEach(() => vi.clearAllMocks());

const request = () => new Request("https://www.test/api/mcp", { method: "POST" });

test("a created Business refreshes its Activity Areas' listings and the internal header stays private", async () => {
  const areas = [{ categoryId: "imoveis", subcategoryId: "venda" }];
  ports.proxy.mockResolvedValue(Response.json({}, { headers: { "x-classifieds-activity-areas": JSON.stringify(areas) } }));
  const response = await POST(request());
  expect(ports.invalidate).toHaveBeenCalledWith(areas);
  expect(response.headers.has("x-classifieds-activity-areas")).toBe(false);
});

test("an unreadable header keeps the tool answer and skips the refresh", async () => {
  ports.proxy.mockResolvedValue(Response.json({ ok: true }, { headers: { "x-classifieds-activity-areas": "{" } }));
  const response = await POST(request());
  expect(ports.invalidate).not.toHaveBeenCalled();
  expect(await response.json()).toEqual({ ok: true });
});
