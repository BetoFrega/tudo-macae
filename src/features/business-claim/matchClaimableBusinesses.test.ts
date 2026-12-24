import { expect, test } from "vitest";
import { matchClaimableBusinesses } from "./matchClaimableBusinesses";

const listed = [
  { id: "hotel", title: "Hotel Atlântico", activityAreas: [], isClaimable: true as const },
  { id: "unimed", title: "Unimed Costa do Sol", activityAreas: [], isClaimable: true as const },
  { id: "joao", title: "Padaria João", activityAreas: [], isClaimable: true as const },
  { id: "sol", title: "Padaria e Pizzaria João", activityAreas: [], isClaimable: true as const },
  { id: "ze", title: "Bar do Zé", activityAreas: [], isClaimable: true as const },
  { id: "bar", title: "Bar Central", activityAreas: [], isClaimable: true as const },
  { id: "owned", title: "Padaria João Antunes", activityAreas: [] },
];

const found = (name: string) => matchClaimableBusinesses(listed, name).map(business => business.id);

test.each([
  ["part of the name", "unim", ["unimed"]],
  ["another spelling of accents, with a connector the page lacks", "PADARIA DO JOAO", ["sol", "joao"]],
  ["one word the page lacks among three", "Pizzaria Joao Filho", ["sol"]],
  ["a short word that tells it apart", "Bar do Zé", ["ze"]],
  ["half of the words", "Hotel Marlim", []],
  ["no letters", " - ", []],
])("finds only pages without an owner by %s", (_case, name, expected) => {
  expect(found(name)).toEqual(expected);
});
