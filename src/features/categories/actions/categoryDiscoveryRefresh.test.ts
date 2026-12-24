import { beforeEach, expect, test, vi } from "vitest";
import { updateTag } from "next/cache";
import { createCategory } from "./createCategory";
import { createSubcategory } from "./createSubcategory";
import { updateCategory } from "./updateCategory";
import { updateSubcategory } from "./updateSubcategory";

vi.mock("next/cache", () => ({ updateTag: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/features/authentication/requireAdministrator", () => ({ requireAdministrator: vi.fn() }));
vi.mock("@/packages/classifieds-api", () => ({
  createManagedCategoryUseCase: vi.fn(),
  createManagedSubcategoryUseCase: vi.fn(),
  updateManagedCategoryUseCase: vi.fn(),
  updateSubcategoryUseCase: vi.fn(),
}));

const input = { id: "category", categoryId: "category", subcategoryId: "subcategory", name: "Categoria", slug: "categoria", order: 0, isActive: true };

beforeEach(() => vi.clearAllMocks());

test.each([
  ["createCategory", () => createCategory(input)],
  ["updateCategory", () => updateCategory(input)],
  ["createSubcategory", () => createSubcategory(input)],
  ["updateSubcategory", () => updateSubcategory(input)],
])("%s refreshes the category lists", async (_, change) => {
  await change();
  expect(updateTag).toHaveBeenCalledWith("categories");
});
