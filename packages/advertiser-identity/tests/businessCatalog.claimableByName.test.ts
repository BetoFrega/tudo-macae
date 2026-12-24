import { expect, test } from "vitest";
import type { AdvertiserProfileData } from "../model";
import { fixture, profile } from "./businessCatalogFixtures";

const claimable = (id: string, title: string, fields: Partial<AdvertiserProfileData> = {}) => {
  const { userId: _, ...record } = profile(id, title, fields);
  return { ...record, claimable: true as const, source: { url: "https://example.com", checkedAt: 1 } };
};

async function found(name: string, records: AdvertiserProfileData[]) {
  return (await fixture(records).catalog.findClaimableByName({ name })).map(business => business.title);
}

test.each([
  ["Pizzaria Sol", "Sol Pizza", "trade words and order"],
  ["bar farol", "Bar do Farol", "case and connectors"],
  ["Vila Doce", "Villa Doce", "doubled letters"],
  ["Tortas & Delicias!", "Tortas e Delícias", "accents and punctuation"],
  ["Goiano Lanche", "Goiano Lanches e Petiscos", "plurals and extra trade words"],
  ["Subway", "Subway - Shopping Plaza Macaé", "a branch after a dash"],
  ["Doce Alma", "Doce Alma Confeitaria Saudável", "a longer registered name"],
  ["Auto Escola Sol", "Sol Autoescola", "a trade word written apart"],
  ["Alliance Jiujitsu", "Alliance Jiu-Jitsu Macaé", "a missing hyphen"],
  ["Estética Farol", "Farol", "a trade the list lacks"],
  ["Unimed", "Unimed Costa do Sol", "a longer name that opens with the typed one"],
  ["Pizzaria", "Pizzaria", "a name made only of trade words"],
  ["A&O", "A&O", "a name made only of connectors"],
  ["A O", "A&O", "connectors written apart"],
  ["美味屋", "美味屋", "letters the word comparison drops"],
])("typing %s finds the ownerless page %s despite %s", async (typed, title) => {
  expect(await found(typed, [claimable("page", title), claimable("other", "Oficina Central")])).toEqual([title]);
});

test.each([
  ["Pizzaria Sol", "Pizzaria Lua"],
  ["Casa Verde", "Casa Azul"],
  ["Pizzaria Sol", "Unimed Costa do Sol"],
  ["Pizzaria", "Pizzaria Sol"],
  ["!!!", "Pizzaria Sol"],
  ["A&O", "Pizzaria Sol"],
])("typing %s leaves %s out", async (typed, title) => {
  expect(await found(typed, [claimable("page", title)])).toEqual([]);
});

test("lists at most three pages, the most alike first", async () => {
  expect(await found("Pizzaria Sol", [
    claimable("a", "Sol Restaurante"), claimable("b", "Sol Pizza e Bar"), claimable("c", "Pizzaria Lua"), claimable("d", "Pizzaria do Sol"), claimable("e", "Sol Pizzaria Bar"),
  ])).toEqual(["Pizzaria do Sol", "Sol Pizzaria Bar", "Sol Pizza e Bar"]);
});

test("puts the typed branch before the others of the same brand", async () => {
  expect(await found("Sol Pizza - Laguna", [
    claimable("a", "Sol Pizza - Cavaleiros"), claimable("b", "Sol Pizza - Laguna"),
  ])).toEqual(["Sol Pizza - Laguna", "Sol Pizza - Cavaleiros"]);
});

test("the identical name comes first, even after three other spellings of it", async () => {
  expect(await found("Sol 21 Pizza", [
    claimable("a", "Pizza do Sol 21"), claimable("b", "Pizza Sol 21"), claimable("c", "Pizza Sol 21!"), claimable("d", "Sol 21 Pizza"),
  ])).toEqual(["Sol 21 Pizza", "Pizza do Sol 21", "Pizza Sol 21"]);
});

test("offers only public pages without an owner, with their public data", async () => {
  const records = [
    claimable("page", "Sol Pizza"),
    profile("owned", "Pizzaria Sol"),
    claimable("hidden", "Pizzaria Sol", { moderation: { hiddenAt: 1, rule: "other", reason: "Teste" } as unknown as NonNullable<AdvertiserProfileData["moderation"]> }),
    claimable("trashed", "Pizzaria Sol", { trashedAt: 1 }),
    claimable("fixture", "Pizzaria Sol", { testFixture: true }),
    claimable("no-area", "Pizzaria Sol", { activityAreas: [{ categoryId: "food", subcategoryId: "inactive" }] }),
  ];
  expect(await fixture(records).catalog.findClaimableByName({ name: "Pizzaria Sol" })).toEqual([{
    id: "page", title: "Sol Pizza", description: "Descrição de Sol Pizza", isClaimable: true,
    contacts: [{ number: "22999999999", isWhatsapp: true }], activityAreas: [{ categoryId: "food", subcategoryId: "snacks" }],
  }]);
});
