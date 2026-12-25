import { beforeEach, expect, test, vi } from "vitest";
import { GET } from "./route";

const reads = vi.hoisted(() => ({ user: vi.fn(), claim: vi.fn() }));
vi.mock("@/features/authentication/actions/getCurrentUser", () => ({ getCurrentUser: reads.user }));
vi.mock("@/packages/classifieds-api/businessClaims", () => ({ businessClaims: { readWhatsapp: reads.claim } }));

beforeEach(() => vi.resetAllMocks());

const get = () => GET(new Request("https://example.test/api/negocios/cafe/pedido-whatsapp"), { params: Promise.resolve({ businessId: "cafe" }) });
const privacy = (response: Response) => [response.headers.get("cache-control"), response.headers.get("vary")];

test("answers only the signed-in account, never from a cache", async () => {
  reads.user.mockResolvedValueOnce(null).mockResolvedValueOnce({ uid: "ana" });
  reads.claim.mockResolvedValue({ owner: true });

  const anonymous = await get();
  expect([anonymous.status, await anonymous.json(), reads.claim.mock.calls.length]).toEqual([401, null, 0]);
  const own = await get();
  expect([own.status, await own.json()]).toEqual([200, { accountId: "ana", claim: { owner: true } }]);
  expect(reads.claim).toHaveBeenCalledWith("cafe");
  expect([privacy(anonymous), privacy(own)]).toEqual([["private, no-store", "Cookie"], ["private, no-store", "Cookie"]]);
});

test("a failure is reported without its details", async () => {
  reads.user.mockResolvedValue({ uid: "ana" });
  reads.claim.mockRejectedValue(new Error("22999990000"));
  const log = vi.spyOn(console, "error").mockImplementation(() => {});

  expect((await get()).status).toBe(503);
  expect(String(log.mock.calls[0]?.[0])).toContain("business_claim.whatsapp.read_failed");
  expect(String(log.mock.calls[0]?.[0])).not.toContain("22999990000");
  log.mockRestore();
});
