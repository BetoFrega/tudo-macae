import type * as entry from "@tudomacae/categories/categoryCatalog";

export async function run(module: typeof entry) {
  const catalog = module.createCategoryCatalog({
    readAll: async () => ({
      categories: [{ id: "category", name: "Category", slug: "category", order: 1, isActive: true }],
      subcategories: [{ id: "subcategory", categoryId: "category", name: "Subcategory", slug: "subcategory", order: 1, isActive: true }],
    }),
  });
  await catalog.list();
}
