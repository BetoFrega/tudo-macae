import { beforeEach, expect, test, vi } from "vitest";
import { updateTag } from "next/cache";
import { invalidateActivityAreaAdvertisers } from "@/features/advertiser-profile/actions/invalidateActivityAreaAdvertisers";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { requireAdministrator } from "@/features/authentication/requireAdministrator";
import { businessTypeRequestVisible } from "@/integrations/advertiser-identity/businessTypeRequestVisibility";
import { businessTypeRequests } from "@/packages/classifieds-api/businessTypeRequests";
import { closeBusinessTypeRequest, decideBusinessTypeRequest, requestBusinessType } from "./actions";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }));
vi.mock("@/features/advertiser-profile/actions/invalidateActivityAreaAdvertisers", () => ({ invalidateActivityAreaAdvertisers: vi.fn() }));
vi.mock("@/features/authentication/actions/getCurrentUser", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/features/authentication/requireAdministrator", () => ({ requireAdministrator: vi.fn() }));
vi.mock("@/integrations/advertiser-identity/businessTypeRequestVisibility", () => ({ businessTypeRequestVisible: vi.fn() }));
vi.mock("@/packages/classifieds-api/businessTypeRequests", () => ({ businessTypeRequests: { request: vi.fn(), close: vi.fn(), decide: vi.fn() } }));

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

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};

test("decides no request when the account is not an administrator (TDM-082 v1)", async () => {
  vi.mocked(requireAdministrator).mockRejectedValue(new Error("authorization failed"));
  await expect(decideBusinessTypeRequest("barco", 10, {}, form({ kind: "create" }))).rejects.toThrow("authorization failed");
  expect(businessTypeRequests.decide).not.toHaveBeenCalled();
});

test("sends the chosen type and refreshes what the page leaves and joins", async () => {
  const previous = [{ categoryId: "food", subcategoryId: "cakes" }];
  const current = [{ categoryId: "leisure", subcategoryId: "tours" }];
  vi.mocked(businessTypeRequests.decide).mockResolvedValue({ previous, current });
  expect(await decideBusinessTypeRequest("barco", 10, {}, form({ kind: "existing", area: "leisure:tours", keepName: "on" }))).toEqual({});
  expect(businessTypeRequests.decide).toHaveBeenCalledWith("barco", 10, { kind: "existing", categoryId: "leisure", subcategoryId: "tours", keepName: true });
  expect(invalidateActivityAreaAdvertisers).toHaveBeenCalledWith([...previous, ...current]);
  expect(updateTag).toHaveBeenCalledWith("advertiser-profile-barco");
});

test("tells the administrator when the type did not change", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(businessTypeRequests.decide).mockRejectedValue(new Error("duplicate"));
  expect(await decideBusinessTypeRequest("barco", 10, {}, form({ kind: "create", categoryId: "leisure", name: "Passeios" }))).toEqual({ error: expect.stringContaining("Não deu para mudar o tipo") });
  expect(updateTag).not.toHaveBeenCalled();
});
