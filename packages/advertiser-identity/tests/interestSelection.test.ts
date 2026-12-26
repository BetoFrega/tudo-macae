import { expect, test } from "vitest";
import { interestSelection } from "../interestSelection";

const items = [
  { id: "cake", name: "Bolo", price: { mode: "fixed" as const, cents: 4500 } },
  { id: "party", name: "Festa", price: { mode: "from" as const, cents: 10000 } },
  { id: "custom", name: "Sob medida", price: { mode: "on_request" as const } },
];
const plain = (text: string) => text.replaceAll("\u00a0", " ");

test("the message lists only what was chosen, with its quantity, the total, the note and the page", () => {
  const selection = interestSelection(items, { cake: 2, removed: 3, party: 0 }, "  sábado  ", "https://example.com/negocio");
  expect(selection.count).toBe(2);
  expect(plain(selection.message)).toBe([
    "Olá! Vi sua página no Tudo Macaé e tenho interesse em:", "", "2x Bolo (R$ 45,00 cada)", "",
    "Total pelos preços da página: R$ 90,00", "Observação: sábado", "", "https://example.com/negocio",
  ].join("\n"));
});

test.each([
  ["a starting price keeps the total open", { cake: 1, party: 1 }, "A partir de R$ 145,00"],
  ["an unpriced item keeps the total open", { cake: 1, custom: 1 }, "A partir de R$ 45,00"],
  ["only unpriced items have no total", { custom: 2 }, "Sob consulta"],
])("%s", (_name, quantities, total) => {
  expect(plain(interestSelection(items, quantities, "", "https://example.com").total)).toBe(total);
});
