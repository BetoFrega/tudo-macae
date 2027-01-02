import { expect, test } from "vitest";
import { decideBusinessTypeAutomatically, type BusinessTypeJudgment } from "./businessTypeAutomaticDecision";

const closest = { categoryId: "food", subcategoryId: "sweets" };
const unrelated: BusinessTypeJudgment = { closest: { ...closest, probability: 0.1 }, sameActivity: 0.05, forbidden: 0, specific: 0, badName: 0, categoryId: "leisure" };
const near = { ...unrelated, closest: { ...closest, probability: 0.9 } };

test("creates a type unlike any listed one in the category that fits", () => {
  expect(decideBusinessTypeAutomatically("passeio de barco", unrelated)).toEqual({ kind: "create", categoryId: "leisure", name: "passeio de barco" });
});

test("keeps the word as another name of the type it repeats", () => {
  expect(decideBusinessTypeAutomatically("docinhos", { ...near, sameActivity: 0.8 })).toEqual({ kind: "existing", ...closest, keepName: true });
});

test("moves a request only one business would use to the broader type", () => {
  expect(decideBusinessTypeAutomatically("bolo de ninho da Ana", { ...near, specific: 0.7 })).toEqual({ kind: "existing", ...closest, keepName: false });
});

test("tells a forbidden request apart from a doubt, so someone looks at the page", () => {
  expect(decideBusinessTypeAutomatically("pedido", { ...unrelated, forbidden: 0.5 })).toBe("forbidden");
});

test.each([
  ["a name that praises or identifies", { badName: 0.4 }],
  ["a specific request with no broader type", { specific: 0.5 }],
  ["a request that may repeat a distant type", { sameActivity: 0.2 }],
  ["a near type that may not be the same activity", { closest: { ...closest, probability: 0.6 }, sameActivity: 0.49 }],
  ["a new type that fits no category", { categoryId: undefined }],
])("leaves %s to an administrator", (_, judged) => {
  expect(decideBusinessTypeAutomatically("pedido", { ...unrelated, ...judged } as BusinessTypeJudgment)).toBeUndefined();
});
