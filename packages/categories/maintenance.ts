import type { CategoryRecord, SubcategoryRecord, createCategoryManagement } from "./categoryManagement";
import { updateSubcategorySchema } from "./validation";

export interface CategorySeed {
  name: string;
  slug: string;
  order: number;
  isActive: boolean;
  subcategories: { name: string; slug: string; order: number; isActive: boolean; otherNames?: string[] }[];
}

export function createCategoryMaintenance(dependencies: {
  management: ReturnType<typeof createCategoryManagement>;
  categories: { findBySlug(slug: string): Promise<CategoryRecord | null> };
  subcategories: {
    findBySlug(categoryId: string, slug: string): Promise<Omit<SubcategoryRecord, "categoryId"> | null>;
    update(categoryId: string, subcategoryId: string, input: Omit<SubcategoryRecord, "id" | "categoryId">): Promise<void>;
  };
  slugify(text: string): string;
  newIdempotencyKey(): string;
}) {
  async function seedSubcategory(categoryId: string, subcategory: CategorySeed["subcategories"][number], onlyMissing: boolean) {
    const otherNames = subcategory.otherNames;
    const child = { name: subcategory.name, slug: dependencies.slugify(subcategory.slug), order: subcategory.order, isActive: subcategory.isActive, ...(otherNames ? { otherNames } : {}) };
    const prior = await dependencies.subcategories.findBySlug(categoryId, child.slug);
    if (!prior) return void await dependencies.management.createSubcategory({ categoryId, ...child, idempotencyKey: dependencies.newIdempotencyKey() });
    if (!onlyMissing) return dependencies.subcategories.update(categoryId, prior.id, child);
    const merged = [...new Set([...prior.otherNames ?? [], ...otherNames ?? []])];
    if (merged.length === (prior.otherNames?.length ?? 0)) return;
    const { id, ...kept } = prior;
    await dependencies.subcategories.update(categoryId, id, { ...kept, otherNames: merged });
  }
  return {
    async updateSubcategory(input: unknown): Promise<void> {
      const { categoryId, subcategoryId, businessOrder, otherNames, ...data } = updateSubcategorySchema.parse(input);
      await dependencies.subcategories.update(categoryId, subcategoryId, {
        ...data,
        ...(businessOrder !== undefined ? { businessOrder } : {}),
        ...(otherNames !== undefined ? { otherNames } : {}),
        slug: dependencies.slugify(data.slug),
      });
    },
    async resolveSubcategoryBySlugs(categorySlug: string, subcategorySlug: string) {
      const category = await dependencies.categories.findBySlug(categorySlug);
      if (!category) return null;
      const subcategory = await dependencies.subcategories.findBySlug(category.id, subcategorySlug);
      return subcategory ? { categoryId: category.id, subcategoryId: subcategory.id } : null;
    },
    /**
     * Restores the configured categories to their configured fields. With `onlyMissing`, what already
     * exists keeps every field, and only gains the configured other names it does not have.
     */
    async seed(configuration: readonly CategorySeed[], { onlyMissing = false }: { onlyMissing?: boolean } = {}): Promise<void> {
      for (const category of configuration) {
        const record = { name: category.name, slug: dependencies.slugify(category.slug), order: category.order, isActive: category.isActive };
        const existing = await dependencies.categories.findBySlug(record.slug);
        let categoryId = existing?.id;
        if (!categoryId) categoryId = (await dependencies.management.createCategory({ ...record, idempotencyKey: dependencies.newIdempotencyKey() })).record.id;
        else if (!onlyMissing) await dependencies.management.updateCategory({ id: categoryId, ...record });
        for (const subcategory of category.subcategories) await seedSubcategory(categoryId, subcategory, onlyMissing);
      }
    },
  };
}
