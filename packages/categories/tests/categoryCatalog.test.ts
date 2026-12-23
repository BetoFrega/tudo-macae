import { describe, expect, test } from "vitest";
import { createCategoryCatalog } from "@tudomacae/categories/categoryCatalog";

const first = { id: "first", name: "Primeira", slug: "primeira", order: 1, isActive: true };
const second = { id: "second", name: "Segunda", slug: "segunda", order: 2, isActive: true };
const child = (id: string, categoryId: string, order = 0) => ({ id, categoryId, name: id, slug: id, order, isActive: true });
const listed = (id: string, order = 0) => ({ id, name: id, slug: id, order, isActive: true });

describe("createCategoryCatalog", () => {
  test("groups each subcategory under its parent, keeping the stored order and childless parents", async () => {
    const catalog = createCategoryCatalog({ readAll: async () => ({
      categories: [first, second, { ...second, id: "childless" }],
      subcategories: [child("a", second.id), child("b", first.id, 1), child("c", second.id, 2)],
    }) });
    await expect(catalog.list()).resolves.toEqual([
      { ...first, subcategories: [listed("b", 1)] },
      { ...second, subcategories: [listed("a"), listed("c", 2)] },
      { ...second, id: "childless", subcategories: [] },
    ]);
  });

  test("leaves out a subcategory whose parent is gone", async () => {
    const catalog = createCategoryCatalog({ readAll: async () => ({ categories: [first], subcategories: [child("orphan", second.id)] }) });
    await expect(catalog.list()).resolves.toEqual([{ ...first, subcategories: [] }]);
  });

  test("propagates a store failure", async () => {
    const error = new Error("provider unavailable");
    const catalog = createCategoryCatalog({ readAll: () => Promise.reject(error) });
    await expect(catalog.list()).rejects.toBe(error);
  });
});
