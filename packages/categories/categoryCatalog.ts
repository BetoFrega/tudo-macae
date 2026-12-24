import type { CategoryRecord, SubcategoryRecord } from "./categoryManagement";

export interface CategoryWithSubcategories extends CategoryRecord {
  subcategories: Omit<SubcategoryRecord, "categoryId">[];
}

export interface CategoryCatalogStore {
  /** Every Categoria and Subcategoria, each list in rank order. */
  readAll(): Promise<{ categories: CategoryRecord[]; subcategories: SubcategoryRecord[] }>;
}

/** Builds the public category catalog; a Subcategoria whose Categoria is absent is left out. */
export function createCategoryCatalog(store: CategoryCatalogStore) {
  return {
    async list(): Promise<CategoryWithSubcategories[]> {
      const { categories, subcategories } = await store.readAll();
      const children = new Map<string, CategoryWithSubcategories["subcategories"]>(categories.map(category => [category.id, []]));
      for (const { categoryId, ...subcategory } of subcategories) children.get(categoryId)?.push(subcategory);
      return categories.map(category => ({ ...category, subcategories: children.get(category.id) ?? [] }));
    },
  };
}
