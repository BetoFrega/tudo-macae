import { describe, expect, test } from "vitest";
import { searchBusinessTypes, suggestBusinessTypes } from "@tudomacae/advertiser-identity/businessTypeSearch";

const types = [
  { id: "doces", name: "Doces", otherNames: ["bolo", "bolo de pote"] },
  { id: "lanches", name: "Lanches", otherNames: ["pote de açaí"] },
  { id: "manutencao", name: "Manutenção", otherNames: ["encanador", "marido de aluguel"] },
];
const ids = (found: { id: string }[]) => found.map(type => type.id);

describe("type suggestion from what the person wrote (TDM-071 v2)", () => {
  test("suggests the types whose other name is written, ignoring accents and plural", () => {
    expect(ids(suggestBusinessTypes(types, "Faço BOLOS por encomenda"))).toEqual(["doces"]);
    expect(ids(suggestBusinessTypes(types, "açaí no pote de sempre e manutencao"))).toEqual(["lanches", "manutencao"]);
  });

  test("suggests nothing for an empty text or a partial match", () => {
    expect(suggestBusinessTypes(types, "")).toEqual([]);
    expect(suggestBusinessTypes(types, "marido e mulher")).toEqual([]);
  });
});

describe("type search by the words people use", () => {
  test("finds a type by the start of a name or other name", () => {
    expect(ids(searchBusinessTypes(types, "encan"))).toEqual(["manutencao"]);
    expect(ids(searchBusinessTypes(types, "doce"))).toEqual(["doces"]);
  });

  test("finds nothing for one letter or an unknown word", () => {
    expect(searchBusinessTypes(types, "e")).toEqual([]);
    expect(searchBusinessTypes(types, "barco")).toEqual([]);
  });
});
