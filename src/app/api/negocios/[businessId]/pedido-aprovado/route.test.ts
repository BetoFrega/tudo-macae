import { beforeEach, expect, test, vi } from "vitest";
import { GET } from "./route";

const mocks = vi.hoisted(() => ({ user: vi.fn(), readOwn: vi.fn() }));
vi.mock("@/features/authentication/actions/getCurrentUser", () => ({ getCurrentUser: mocks.user }));
vi.mock("@/packages/classifieds-api/businessClaims", () => ({ businessClaims: { readOwn: mocks.readOwn } }));

const read = () => GET(new Request("https://example.test"), { params: Promise.resolve({ businessId: "business" }) });

beforeEach(() => {
  mocks.user.mockResolvedValue({ uid: "owner" });
});

test.each([
  ["the owner through an approved request", { owner: true, claim: { status: "approved", operationId: "op-7" } }, "op-7"],
  ["an owner whose request did not record its submission", { owner: true, claim: { status: "approved" } }, null],
  ["an owner without a request", { owner: true, claim: null }, null],
  ["an owner whose latest request was refused", { owner: true, claim: { status: "rejected", operationId: "op-7" } }, null],
  ["someone who no longer owns the page", { owner: false, claim: { status: "approved", operationId: "op-7" } }, null],
])("%s receives only the matching request, uncached", async (_, own, request) => {
  mocks.readOwn.mockResolvedValue(own);
  const response = await read();

  expect(await response.json()).toEqual({ request });
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
});

test("a visitor without an account learns nothing", async () => {
  mocks.user.mockResolvedValue(null);
  expect((await read()).status).toBe(401);
  expect(mocks.readOwn).not.toHaveBeenCalled();
});

test("a failed read is reported without its message, under the id its answer carries", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.readOwn.mockRejectedValue(new Error("private detail"));

  const response = await read();
  expect(response.status).toBe(503);
  expect(response.headers.get("x-request-id")).toBeTruthy();
  expect(log).toHaveBeenCalledWith(expect.stringContaining(response.headers.get("x-request-id")!));
  expect(log).toHaveBeenCalledWith(expect.stringContaining("business_claim_draft_recovery"));
  expect(log).not.toHaveBeenCalledWith(expect.stringContaining("private detail"));
});
