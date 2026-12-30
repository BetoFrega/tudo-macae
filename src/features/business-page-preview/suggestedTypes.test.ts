import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { suggestedTypes } from "./suggestedTypes";

const catalog = JSON.parse(readFileSync("packages/categories/initial-categories.json", "utf8")) as { name: string; subcategories: { name: string }[] }[];
const categories = catalog.map(category => ({
  id: category.name,
  name: category.name,
  isActive: true,
  subcategories: category.subcategories.map(({ name }) => ({ id: name, name, isActive: true })),
}));
const names = (text: string) => suggestedTypes(text, categories).map(area => area.split(":")[1]);

test.each([
  ["faço bolo por encomenda", ["Doces"]],
  ["Bolos, DOCINHOS e tortas", ["Doces"]],
  ["sou encanador", ["Domésticos", "Hidráulica", "Manutenção"]],
  ["venda de bolos e aulas", ["Doces"]],
  ["hambúrgueres artesanais", ["Lanches"]],
  // Words that also belong to everyday phrases do not count on their own.
  ["faço bolo, chama no meu celular", ["Doces"]],
  ["entrego rápido e seguro, na porta da escola", []],
  ["faço de tudo um pouco", []],
  ["", []],
])("finds the types of %j (TDM-071 v2)", (text, found) => {
  expect(names(text).sort()).toEqual(found);
});
