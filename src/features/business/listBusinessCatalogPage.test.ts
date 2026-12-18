import { beforeEach, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cacheTag: vi.fn(),
  listBusinessesUseCase: vi.fn(),
}));

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: mocks.cacheTag }));

vi.mock("@/packages/classifieds-api", () => ({
  activityAreaCivilDate: () => "2026-12-18",
  listBusinessesUseCase: mocks.listBusinessesUseCase,
}));

import { businessCatalogTaxonomyTag } from "@/features/advertiser-profile/actions/activityAreas";
import { listBusinessCatalogPage } from "./listBusinessCatalogPage";

beforeEach(() => {
  vi.clearAllMocks();
});

test("reads the requested catalog page under the tags that profile and category writes expire", async () => {
  mocks.listBusinessesUseCase.mockResolvedValueOnce({ items: [{ id: "bolo-da-ana" }], nextCursor: "next" });

  await expect(listBusinessCatalogPage({ categoryId: "food", cursor: "page-2" }))
    .resolves.toEqual({ items: [{ id: "bolo-da-ana" }], nextCursor: "next" });
  expect(mocks.listBusinessesUseCase).toHaveBeenCalledWith({ categoryId: "food", cursor: "page-2" });
  expect(mocks.cacheTag).toHaveBeenCalledWith("categories", businessCatalogTaxonomyTag);
});
