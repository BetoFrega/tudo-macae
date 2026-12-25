import { beforeEach, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ cacheLife: vi.fn(), cacheTag: vi.fn(), listSitemapBusinessesUseCase: vi.fn(), today: vi.fn(() => "2026-12-24") }));
vi.mock("next/cache", () => ({ cacheLife: mocks.cacheLife, cacheTag: mocks.cacheTag }));
vi.mock("@/packages/classifieds-api", () => ({ activityAreaCivilDate: mocks.today, listSitemapBusinessesUseCase: mocks.listSitemapBusinessesUseCase }));
vi.mock("@/features/categories/actions/getCategories", () => ({
  getCategories: async () => [{ id: "servicos", name: "Serviços", slug: "servicos", order: 1, isActive: true, subcategories: [{ id: "internet", name: "Internet", order: 1, isActive: true }] }],
}));

import { businessCatalogTaxonomyTag } from "@/features/advertiser-profile/actions/activityAreas";
import { readMural } from "./readMural";

const business = (id: string, title: string) => ({ id, title, contacts: [{ number: "22999990000", isWhatsapp: true }], activityAreas: [{ categoryId: "servicos", subcategoryId: "internet" }] });

beforeEach(() => {
  mocks.today.mockReturnValue("2026-12-24");
});

test("leaves out only the site's own page, keeps telephones on the server and expires with the catalog", async () => {
  const own = "owner-7de958ddd7af4ebbcac0ea668d543c88a50c6513abe65ab288e66c2d7a423c2a";
  mocks.listSitemapBusinessesUseCase.mockResolvedValue([
    business(own, "Tudo Macaé"),
    ...Array.from({ length: 13 }, (_, index) => business(`b${index}`, `Negócio ${index}`)),
  ]);
  for (const selection of [{}, { search: "negócio" }]) {
    vi.clearAllMocks();
    const view = await readMural(selection, {});
    expect(view.total).toBe(13);
    expect(view.plates).toHaveLength(10);
    expect(JSON.stringify(view)).not.toMatch(/22999990000|owner-7de/u);
    expect(mocks.cacheLife).toHaveBeenCalledWith("minutes");
    expect(mocks.cacheTag).toHaveBeenCalledWith("categories", businessCatalogTaxonomyTag);
  }
  const longer = await readMural({}, { mostrar: "34" });
  expect(longer.plates.slice(0, 10)).toEqual((await readMural({}, {})).plates);
  expect(new Set(longer.plates.map(plate => plate.id)).size).toBe(13);
});

test("a list continued after midnight keeps the plates already seen", async () => {
  mocks.listSitemapBusinessesUseCase.mockResolvedValue(Array.from({ length: 13 }, (_, index) => business(`b${index}`, `Negócio ${index}`)));
  const seen = await readMural({}, {});
  mocks.today.mockReturnValue("2026-12-25");
  const longer = await readMural({}, { mostrar: "34", dia: seen.day });
  expect(longer.plates.slice(0, 10)).toEqual(seen.plates);
  expect((await readMural({}, {})).plates).not.toEqual(seen.plates);
});
