import { expect, test } from "vitest";
import { matchClaimableBusinesses } from "./matchClaimableBusinesses";

const listed = [
  { id: "hotel", title: "Hotel Atlântico", activityAreas: [], isClaimable: true as const },
  { id: "unimed", title: "Unimed Costa do Sol", activityAreas: [], isClaimable: true as const },
  { id: "joao", title: "Padaria João", activityAreas: [], isClaimable: true as const },
  { id: "sol", title: "Padaria e Pizzaria João", activityAreas: [], isClaimable: true as const },
  { id: "ze", title: "Bar do Zé", activityAreas: [], isClaimable: true as const },
  { id: "bar", title: "Bar Central", activityAreas: [], isClaimable: true as const },
  { id: "pet", title: "Pet Shop Amigo", activityAreas: [], isClaimable: true as const },
  { id: "loja", title: "Loja da Maria", activityAreas: [], isClaimable: true as const },
  { id: "auto", title: "Autopeças Macaé", activityAreas: [], isClaimable: true as const },
  { id: "owned", title: "Padaria João Antunes", activityAreas: [] },
];

const found = (name: string) => matchClaimableBusinesses(listed, name).businesses.map(business => business.id);

test.each([
  ["part of the name", "unim", ["unimed"]],
  ["another spelling of accents, with a connector the page lacks", "PADARIA DO JOAO", ["joao", "sol"]],
  ["one word the page lacks among three", "Pizzaria Joao Filho", ["sol"]],
  ["a short word that tells it apart", "Bar do Zé", ["ze"]],
  ["the company type the page lacks", "Loja da Maria Ltda ME", ["loja"]],
  ["words the page writes apart", "Petshop Amigo", ["pet"]],
  ["words the page writes together", "Auto Peças", ["auto"]],
  ["half of the words", "Hotel Marlim", []],
  ["no letters", " - ", []],
])("finds only pages without an owner by %s", (_case, name, expected) => {
  expect(found(name)).toEqual(expected);
});

test("a full name comes before the many titles that contain it, and the cut is announced", () => {
  const shops = Array.from({ length: 25 }, (_, index) => ({ id: `shop-${index}`, title: `Loja ${index} Shopping Plaza Macaé`, activityAreas: [], isClaimable: true as const }));
  const plaza = { id: "plaza", title: "Shopping Plaza Macaé", activityAreas: [], isClaimable: true as const };
  const { businesses, hasMore } = matchClaimableBusinesses([...shops, plaza], "Shopping Plaza Macaé");

  expect(businesses[0]).toBe(plaza);
  expect(businesses).toHaveLength(20);
  expect(hasMore).toBe(true);
});
