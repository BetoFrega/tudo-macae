import { expect, test } from "vitest";
import type { BusinessPublicData } from "../business";
import {
  arrangeBusinessMural,
  findInMural,
  muralType,
  nearbyBusinessTypes,
  toMuralEntries,
} from "../businessMural";

const area = (subcategoryId: string, categoryId = "saude") => ({ categoryId, subcategoryId });

function business(id: string, subcategoryIds: string[], isWhatsapp = true, extra: Partial<BusinessPublicData> = {}): BusinessPublicData {
  return {
    id, title: id, contacts: [{ number: "22999990000", isWhatsapp }],
    activityAreas: subcategoryIds.map(subcategoryId => area(subcategoryId)),
    ...extra,
  };
}

const ids = (businesses: { id: string }[]) => businesses.map(({ id }) => id);

const city = [
  ...["d1", "d2", "d3", "d4"].map(id => business(id, ["dentistas"])),
  ...["c1", "c2"].map(id => business(id, ["clinicas", "dentistas"])),
  business("f1", ["farmacias"]),
  ...["t1", "t2", "t3"].map(id => business(id, ["farmacias"], false)),
];

test("every business with WhatsApp comes before any without, and none is left out", () => {
  const arranged = ids(arrangeBusinessMural(city, "2026-12-24"));
  expect(arranged.slice(-3).toSorted()).toEqual(["t1", "t2", "t3"]);
  expect(arranged.toSorted()).toEqual(ids(city).toSorted());
});

test("each round takes one business per first subcategory", () => {
  const [first, second, third] = [[0, 3], [3, 5], [5, 7]].map(([from, to]) =>
    ids(arrangeBusinessMural(city, "2026-12-24")).slice(from, to).map(id => id[0]).toSorted().join(""));
  expect([first, second, third]).toEqual(["cdf", "cd", "dd"]);
});

test("the order holds for the day, whatever the input order, and changes on the next", () => {
  const today = ids(arrangeBusinessMural(city, "2026-12-24"));
  expect(ids(arrangeBusinessMural(city.toReversed(), "2026-12-24"))).toEqual(today);
  expect(ids(arrangeBusinessMural(city, "2026-12-25"))).not.toEqual(today);
});

test("a complete page has no priority", () => {
  const plain = ["a", "b", "c", "d", "e", "f"].map(id => business(id, ["dentistas"]));
  const complete = plain.map(item => item.id === "f" ? { ...item, photoURL: "https://images.example/f.webp" } : item);
  expect(ids(arrangeBusinessMural(complete, "2026-12-24"))).toEqual(ids(arrangeBusinessMural(plain, "2026-12-24")));
});

const subcategory = (id: string, name: string) => ({ id, name, order: 1, isActive: true });
const categories = [
  { id: "saude", name: "Saúde", slug: "saude", order: 1, isActive: true, subcategories: [subcategory("dentistas", "Dentistas"), subcategory("clinicas", "Clínicas")] },
  { id: "casa", name: "Casa", slug: "casa", order: 2, isActive: true, subcategories: [subcategory("eletricistas", "Eletricistas")] },
];
const entries = toMuralEntries([
  business("sorriso", ["dentistas"], true, { title: "Sorriso Macaé", description: "Atendimento de acidentes." }),
  business("vida", ["clinicas", "dentistas"], true, { title: "Clínica Vida" }),
  business("luz", [], true, { title: "Luz do João", description: "Conserto de chuveiros.", activityAreas: [area("eletricistas", "casa")] }),
], categories);
const found = (selection: Parameters<typeof findInMural>[1]) => ids(findInMural(entries, selection));

test("search ignores accents, plurals, the city and words that only contain the term", () => {
  expect(found({ search: "dentista em Macaé" })).toEqual(["sorriso", "vida"]);
  expect(found({ search: "JOAO chuveiro" })).toEqual(["luz"]);
  expect(found({ search: "chuveiro no João" })).toEqual(["luz"]);
  expect(found({ search: "cliente" })).toEqual([]);
  expect(found({ search: "dente" })).toEqual([]);
  expect(found({ search: "!!!" })).toEqual([]);
});

test("a filter counts every activity area and explains the plate with the matching one", () => {
  expect(found({ categoryId: "saude", subcategoryId: "dentistas" })).toEqual(["sorriso", "vida"]);
  expect(found({ categoryId: "casa", search: "clinica" })).toEqual([]);
  expect(muralType(entries[1]!, { categoryId: "saude", subcategoryId: "dentistas" })?.name).toBe("Dentistas");
  expect(muralType(entries[1]!, {})?.name).toBe("Clínicas");
});

test("nearby types prefer answers outside the filter, then suggestions, then the largest", () => {
  const names = (...input: [Parameters<typeof findInMural>[1], ReturnType<typeof area>[]]) =>
    nearbyBusinessTypes(entries, ...input).types.map(type => type.name);
  expect(names({ categoryId: "saude", search: "chuveiro" }, [area("dentistas")])).toEqual(["Eletricistas", "Dentistas"]);
  expect(names({ search: "aparelho" }, [area("dentistas"), area("sem-negocio")])).toEqual(["Dentistas"]);
  expect(names({ categoryId: "casa", search: "aparelho" }, [])).toEqual(["Eletricistas"]);
  expect(nearbyBusinessTypes(entries, { search: "aparelho" }, []).types[0]).toMatchObject({ name: "Dentistas", examples: ["Sorriso Macaé", "Clínica Vida"] });
  const related = (...suggested: ReturnType<typeof area>[]) => nearbyBusinessTypes(entries, { search: "aparelho" }, suggested).related;
  expect([related(area("dentistas")), related(area("sem-negocio")), related()]).toEqual([true, false, false]);
});
