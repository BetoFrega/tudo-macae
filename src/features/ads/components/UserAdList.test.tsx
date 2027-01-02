import type { ReactElement } from "react";
import { beforeEach, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCategoriesLive: vi.fn(),
  listAdsByUserUseCase: vi.fn(),
}));

vi.mock("next/navigation", () => ({ unauthorized: vi.fn() }));
vi.mock("@/features/authentication/actions/getCurrentUser", () => ({ getCurrentUser: async () => ({ uid: "user-1" }) }));
vi.mock("@/features/categories/actions/getCategories", () => ({ getCategoriesLive: mocks.getCategoriesLive }));
vi.mock("@/integrations/ads/use-cases/listAdsByUserUseCase", () => ({ listAdsByUserUseCase: mocks.listAdsByUserUseCase }));
vi.mock("@/integrations/ads/publication", () => ({ listPublications: async () => [] }));
vi.mock("@/features/advertiser-profile/actions/getUserAdvertiserProfiles", () => ({ getUserAdvertiserProfiles: async () => [] }));
vi.mock("./UserAdListClient", () => ({ UserAdListClient: () => null }));
vi.mock("@/integrations/advertiser-identity/businessPointsStoreVisibility", () => ({ businessPointsStoreVisible: async () => false }));

import { ClassifiedsRequestError } from "@tudomacae/classifieds-client/protocol";
import UserAdList from "./UserAdList";

type ListedAd = { categoryName: string; subcategoryName: string };
const listedAds = async () => ((await UserAdList()) as ReactElement<{ ads: ListedAd[] }>).props.ads;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.listAdsByUserUseCase.mockResolvedValue([{ id: "ad-1", categoryId: "food", subcategoryId: "bakery" }]);
});

test("lists the ads without category names when the category read times out", async () => {
  mocks.getCategoriesLive.mockRejectedValueOnce(new DOMException("The operation was aborted due to timeout", "TimeoutError"));

  await expect(listedAds()).resolves.toMatchObject([{ categoryName: "Sem categoria", subcategoryName: "Sem subcategoria" }]);
  expect(console.error).toHaveBeenCalledOnce();
  expect(JSON.parse(String(vi.mocked(console.error).mock.calls[0]![0]))).toMatchObject({
    event: "ads.user_list.categories_read_failed", outcome: "failed", cause: "unexpected", route: "/minha-conta/anuncios",
  });
});

test("leaves a category failure the Worker already reported to its log", async () => {
  mocks.getCategoriesLive.mockRejectedValueOnce(new ClassifiedsRequestError("unavailable", "request-1", true));

  await expect(listedAds()).resolves.toHaveLength(1);
  expect(console.error).not.toHaveBeenCalled();
});

test("names each ad's category and subcategory when the read succeeds", async () => {
  mocks.getCategoriesLive.mockResolvedValueOnce([{ id: "food", name: "Alimentação", subcategories: [{ id: "bakery", name: "Padarias" }] }]);

  await expect(listedAds()).resolves.toMatchObject([{ categoryName: "Alimentação", subcategoryName: "Padarias" }]);
});
