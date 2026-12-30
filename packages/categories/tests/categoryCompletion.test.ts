import { expect, test, vi } from "vitest";
import { createCategoryMaintenance } from "@tudomacae/categories/maintenance";

const configuration = [{ name: "Serviços", slug: "servicos", order: 4, isActive: true, subcategories: [
  { name: "Manutenção", slug: "manutencao", order: 3, isActive: true, otherNames: ["pedreiro"] },
  { name: "Elétrica", slug: "eletrica", order: 13, isActive: true, otherNames: ["eletricista"] },
] }];

test("completing the initial categories creates what is missing and changes no field an administrator set", async () => {
  const management = { createCategory: vi.fn(), updateCategory: vi.fn(), createSubcategory: vi.fn() };
  const update = vi.fn();
  const kept = { id: "m", name: "Reparos", slug: "manutencao", order: 1, businessOrder: 2, isActive: false, otherNames: ["pintor"] };
  const maintenance = createCategoryMaintenance({
    management: management as never,
    categories: { findBySlug: async () => ({ id: "s", name: "Nossos serviços", slug: "servicos", order: 1, isActive: true }) },
    subcategories: { findBySlug: async (_, slug) => slug === "manutencao" ? kept : null, update },
    slugify: text => text,
    newIdempotencyKey: () => "key",
  });

  await maintenance.seed(configuration, { onlyMissing: true });

  expect(management.updateCategory).not.toHaveBeenCalled();
  expect(update).toHaveBeenCalledExactlyOnceWith("s", "m", { name: "Reparos", slug: "manutencao", order: 1, businessOrder: 2, isActive: false, otherNames: ["pintor", "pedreiro"] });
  expect(management.createSubcategory).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ categoryId: "s", slug: "eletrica", otherNames: ["eletricista"] }));
});
