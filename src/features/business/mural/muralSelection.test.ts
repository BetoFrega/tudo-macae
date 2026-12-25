import { expect, test } from "vitest";
import { longerMuralHref, muralHref, readMuralDay, readMuralSelection, readMuralSize } from "./muralSelection";

const subcategory = { id: "dentistas", name: "Dentistas", slug: "dentistas", order: 1, isActive: true };
const categories = [{ id: "saude", name: "Saúde", slug: "saude", order: 1, isActive: true, subcategories: [subcategory] }] as unknown as Parameters<typeof readMuralSelection>[1];

const parametersOf = (href: string) => Object.fromEntries(new URL(href, "https://example.test").searchParams);

test("the address restores the search, the type and the number of plates", () => {
  const selection = { search: "pão & bolo", categoryId: "saude", subcategoryId: "dentistas" };
  const parameters = parametersOf(longerMuralHref(selection, 10, "2026-12-24"));
  expect(readMuralSelection(parameters, categories)).toEqual(selection);
  expect(readMuralSize(parameters)).toBe(34);
  expect(readMuralDay(parameters, "2026-12-25")).toBe("2026-12-24");
  expect(muralHref({})).toBe("/");
  expect(longerMuralHref({}, 34, "2026-12-24")).toBe("/?mostrar=58&dia=2026-12-24");
});

test("an edited address falls back to the mural and to whole pages", () => {
  expect(readMuralSelection(parametersOf("/?categoria=outra&subcategoria=dentistas"), categories)).toEqual({});
  expect(["x", "-1", "10", "11", "35", "5003"].map(mostrar => readMuralSize({ mostrar }))).toEqual([10, 10, 10, 34, 58, 5026]);
  expect(["2026-12-18", "2026-12-17", "2026-12-26", "2026-13-40", "x"].map(dia => readMuralDay({ dia }, "2026-12-25")))
    .toEqual(["2026-12-18", "2026-12-25", "2026-12-25", "2026-12-25", "2026-12-25"]);
  expect(readMuralDay({}, "2026-12-25")).toBe("2026-12-25");
});
