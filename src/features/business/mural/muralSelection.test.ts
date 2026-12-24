import { expect, test } from "vitest";
import { muralHref, nextMuralSize, readMuralSelection, readMuralSize } from "./muralSelection";

const subcategory = { id: "dentistas", name: "Dentistas", slug: "dentistas", order: 1, isActive: true };
const categories = [{ id: "saude", name: "Saúde", slug: "saude", order: 1, isActive: true, subcategories: [subcategory] }] as unknown as Parameters<typeof readMuralSelection>[1];

const parametersOf = (href: string) => Object.fromEntries(new URL(href, "https://example.test").searchParams);

test("the address restores the search, the type and the number of plates", () => {
  const selection = { search: "pão & bolo", categoryId: "saude", subcategoryId: "dentistas" };
  const parameters = parametersOf(muralHref(selection, nextMuralSize(10)));
  expect(readMuralSelection(parameters, categories)).toEqual(selection);
  expect(readMuralSize(parameters)).toBe(34);
  expect(muralHref({})).toBe("/");
});

test("an edited address falls back to the mural and to whole pages", () => {
  expect(readMuralSelection(parametersOf("/?categoria=outra&subcategoria=dentistas"), categories)).toEqual({});
  expect(["x", "-1", "10", "11", "35", "99999999"].map(mostrar => readMuralSize({ mostrar }))).toEqual([10, 10, 10, 34, 58, 5002]);
});
