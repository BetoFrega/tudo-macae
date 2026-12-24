import { expect, test, vi } from "vitest";
import { searchClaimableBusinesses } from "./searchClaimableBusinesses";

vi.mock("@/packages/classifieds-api", () => ({
  listSitemapBusinessesUseCase: async () => [
    { id: "hotel", title: "Hotel Atlântico", activityAreas: [], isClaimable: true },
    { id: "unimed", title: "Unimed Costa do Sol", activityAreas: [], isClaimable: true },
    { id: "joao", title: "Padaria João", activityAreas: [], isClaimable: true },
    { id: "sol", title: "Padaria e Pizzaria João", activityAreas: [], isClaimable: true },
    { id: "ze", title: "Bar do Zé", activityAreas: [], isClaimable: true },
    { id: "bar", title: "Bar Central", activityAreas: [], isClaimable: true },
    { id: "owned", title: "Padaria João Antunes", activityAreas: [] },
  ],
}));

const found = async (name: string) => (await searchClaimableBusinesses(name)).map(business => business.id);

test.each([
  ["part of the name", "unim", ["unimed"]],
  ["another spelling of accents, with a connector the page lacks", "PADARIA DO JOAO", ["sol", "joao"]],
  ["one word the page lacks among three", "Pizzaria Joao Filho", ["sol"]],
  ["a short word that tells it apart", "Bar do Zé", ["ze"]],
  ["half of the words", "Hotel Marlim", []],
  ["no letters", " - ", []],
])("finds only pages without an owner by %s", async (_case, name, expected) => {
  expect(await found(name)).toEqual(expected);
});
