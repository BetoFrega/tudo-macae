import { describe, expect, test } from "vitest";
import { searchBusinessTypes } from "@tudomacae/advertiser-identity/businessTypeSearch";

const types = [
  { id: "doces", name: "Doces", otherNames: ["bolo", "bolo de pote"] },
  { id: "lanches", name: "Lanches", otherNames: ["pote de açaí"] },
  { id: "manutencao", name: "Manutenção", otherNames: ["encanador", "marido de aluguel"] },
];
const ids = (found: { id: string }[]) => found.map(type => type.id);

describe("type search by the words people use (TDM-085 v1)", () => {
  test("finds a type by the start of a name or other name", () => {
    expect(ids(searchBusinessTypes(types, "encan"))).toEqual(["manutencao"]);
    expect(ids(searchBusinessTypes(types, "doce"))).toEqual(["doces"]);
  });

  test("finds nothing for one letter or an unknown word", () => {
    expect(searchBusinessTypes(types, "e")).toEqual([]);
    expect(searchBusinessTypes(types, "barco")).toEqual([]);
  });
});
