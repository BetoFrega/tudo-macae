import { beforeEach, expect, test, vi } from "vitest";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { requireAdministrator } from "@/features/authentication/requireAdministrator";
import { businessTypeRequestVisible } from "@/integrations/advertiser-identity/businessTypeRequestVisibility";
import { businessTypeRequests } from "@/packages/classifieds-api/businessTypeRequests";
import { closeBusinessTypeRequest, requestBusinessType } from "./actions";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/features/authentication/actions/getCurrentUser", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/features/authentication/requireAdministrator", () => ({ requireAdministrator: vi.fn() }));
vi.mock("@/integrations/advertiser-identity/businessTypeRequestVisibility", () => ({ businessTypeRequestVisible: vi.fn() }));
vi.mock("@/packages/classifieds-api/businessTypeRequests", () => ({ businessTypeRequests: { request: vi.fn(), close: vi.fn() } }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(businessTypeRequestVisible).mockResolvedValue(true);
  vi.mocked(getCurrentUser).mockResolvedValue({ uid: "owner" } as Awaited<ReturnType<typeof getCurrentUser>>);
});

test.each([
  ["the release is off", () => vi.mocked(businessTypeRequestVisible).mockResolvedValue(false)],
  ["nobody is signed in", () => vi.mocked(getCurrentUser).mockResolvedValue(null)],
])("keeps no request while %s", async (_, arrange) => {
  arrange();
  expect(await requestBusinessType("barco", "passeio de barco")).toBe(false);
  expect(businessTypeRequests.request).not.toHaveBeenCalled();
});

test("reports a request the Worker did not keep instead of failing the publication", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(businessTypeRequests.request).mockRejectedValue(new Error("unavailable"));
  expect(await requestBusinessType("barco", "passeio de barco")).toBe(false);
});

test("closes no request when the account is not an administrator (TDM-082 v1)", async () => {
  vi.mocked(requireAdministrator).mockRejectedValue(new Error("authorization failed"));
  await expect(closeBusinessTypeRequest("barco")).rejects.toThrow("authorization failed");
  expect(businessTypeRequests.close).not.toHaveBeenCalled();
});
