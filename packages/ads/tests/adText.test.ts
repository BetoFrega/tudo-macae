import { expect, test } from "vitest";
import { presentAdText } from "../adText";

test("drops pasted Markdown markers and keeps words and line breaks", () => {
  const pasted = [
    "### FJ Soluções Tech | Sites",
    "💻 **NOSSOS SERVIÇOS:**",
    "* Lojas virtuais",
    "- Cardápios com __QR Code__",
    "Veja [nosso portfólio](https://fjsolucoes.tech)",
  ].join("\n");

  expect(presentAdText(pasted)).toBe([
    "FJ Soluções Tech | Sites",
    "💻 NOSSOS SERVIÇOS:",
    "• Lojas virtuais",
    "• Cardápios com QR Code",
    "Veja nosso portfólio (https://fjsolucoes.tech)",
  ].join("\n"));
});

test("leaves plain prose untouched, including lone symbols people type", () => {
  const plain = "Apartamento 2*3 quartos - aceito #permuta\nPreço: R$ 1.200 - 3x sem juros";
  expect(presentAdText(plain)).toBe(plain);
});
