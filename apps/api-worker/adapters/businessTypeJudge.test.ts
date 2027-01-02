import { expect, test, vi } from "vitest";
import { createBusinessTypeJudge } from "./businessTypeJudge";

const categories = async () => [
  { id: "food", name: "Comida", isActive: true, subcategories: [
    { id: "sweets", name: "Doces", isActive: true, otherNames: ["bolo"] },
    { id: "retired", name: "Antigo", isActive: false },
  ] },
  { id: "leisure", name: "Lazer", isActive: true, subcategories: [{ id: "gyms", name: "Academias", isActive: true }] },
];

test("asks about the closest active type and reads the probabilities back as ids", async () => {
  const run = vi.fn()
    .mockResolvedValueOnce({ answers: { match: { probabilities: { t0: 0.2, t1: 0.3, none: 0.5 } }, category: { probabilities: { c1: 0.8, none: 0.2 } } } })
    .mockResolvedValueOnce({ answers: { same: { noul: 0.1 }, forbidden: { noul: 0 }, specific: { noul: 0 }, badName: { noul: 0 } } });

  const judgment = await createBusinessTypeJudge({ run }, categories)("passeio de barco");

  expect(judgment).toEqual({ closest: { categoryId: "leisure", subcategoryId: "gyms", probability: 0.3 }, sameActivity: 0.1, forbidden: 0, specific: 0, badName: 0, categoryId: "leisure" });
  expect(run.mock.calls[0]).toMatchObject(["@cf/cloudflare/clef-flash", { questions: { match: { criteria: { t0: "Doces (bolo)", t1: "Academias", none: "Nenhum deles" } } } }]);
  expect(run.mock.calls[1]![1].questions.same.instructions).toContain("Academias");
});

test("refuses an answer without the probabilities", async () => {
  await expect(createBusinessTypeJudge({ run: async () => ({ answers: {} }) }, categories)("passeio")).rejects.toThrow();
});
