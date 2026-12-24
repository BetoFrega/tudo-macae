import { beforeEach, expect, test, vi } from "vitest";
import { revalidateTag, updateTag } from "next/cache";
import { expireActivityAreaAdvertisers, invalidateActivityAreaAdvertisers } from "./invalidateActivityAreaAdvertisers";

vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
}));

beforeEach(() => vi.clearAllMocks());

test("invalidates every affected subcategory once", () => {
  invalidateActivityAreaAdvertisers([
    { categoryId: "old-category", subcategoryId: "old-subcategory" },
    { categoryId: "new-category", subcategoryId: "new-subcategory" },
    { categoryId: "old-category", subcategoryId: "old-subcategory" },
  ]);

  expect(updateTag).toHaveBeenCalledTimes(3);
  expect(updateTag).toHaveBeenCalledWith(
    "activity-area-advertisers:old-category:old-subcategory",
  );
  expect(updateTag).toHaveBeenCalledWith(
    "activity-area-advertisers:new-category:new-subcategory",
  );
  expect(updateTag).toHaveBeenCalledWith("business-catalog-taxonomy");
});

test("does not invalidate the catalog when no activity area changed", () => {
  invalidateActivityAreaAdvertisers([]);

  expect(updateTag).not.toHaveBeenCalled();
});

test("a Route Handler expires the same listings without the call Next refuses there", () => {
  expireActivityAreaAdvertisers([{ categoryId: "category", subcategoryId: "subcategory" }]);

  expect(vi.mocked(revalidateTag).mock.calls).toEqual([
    ["activity-area-advertisers:category:subcategory", "max"],
    ["business-catalog-taxonomy", "max"],
  ]);
  expect(updateTag).not.toHaveBeenCalled();
});
