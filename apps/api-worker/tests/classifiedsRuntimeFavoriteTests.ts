import { expect, test } from "vitest";
import { z } from "zod";
import { call, capability, category, classifiedsDatabase, now, ownerActor, profile } from "./classifiedsRuntimeHarness";

const ana = { actor: { ...ownerActor, uid: "ana" } };
const bia = { actor: { ...ownerActor, uid: "bia" } };
const listed = z.array(z.object({ id: z.string(), title: z.string() }));

async function seedBusinesses(...ids: string[]) {
  const subcategory = { kind: "subcategory", id: "subcategory", namespace: "category", body: { name: "Bolos", slug: "bolos", order: 1, isActive: true, categoryId: "category" } };
  const result = await call({ action: "importRecords", records: [category("category"), subcategory, ...ids.map(id => profile(id))] });
  expect(result.error, result.message).toBeUndefined();
}

const favoriteRows = async () => (await (await classifiedsDatabase()).prepare("SELECT user_id, profile_id, created_at FROM classifieds_favorites ORDER BY user_id, profile_id").all()).results;

test("favorites persist once per account and Business in D1 and answer only for the signed-in account", async () => {
  await seedBusinesses("trilhas", "bolos");
  expect((await capability("favorites.add", { id: "trilhas" }, { actor: undefined })).error).toBe("AdvertiserProfileAccessError");
  expect((await capability("favorites.add", { id: "trilhas", userId: "bia" }, ana)).error).toBe("ZodError");
  expect((await capability("favorites.add", { id: "trilhas" }, { ...ana, referralProgramReleased: false })).error).toBe("AdvertiserProfileAccessError");
  expect((await capability("favorites.mine", null, { ...ana, referralProgramReleased: false })).error).toBe("AdvertiserProfileAccessError");

  expect((await capability("favorites.add", { id: "trilhas" }, ana)).value).toEqual({ favorited: true });
  expect((await capability("favorites.add", { id: "trilhas" }, { ...ana, now: now + 5 })).value).toEqual({ favorited: true });
  expect((await capability("favorites.add", { id: "bolos" }, { ...ana, now: now + 10 })).value).toEqual({ favorited: true });
  expect((await capability("favorites.add", { id: "trilhas" }, bia)).value).toEqual({ favorited: true });
  expect(await favoriteRows()).toEqual([
    { user_id: "ana", profile_id: "bolos", created_at: now + 10 },
    { user_id: "ana", profile_id: "trilhas", created_at: now },
    { user_id: "bia", profile_id: "trilhas", created_at: now },
  ]);
  expect(listed.parse((await capability("favorites.mine", null, ana)).value).map(item => item.id)).toEqual(["bolos", "trilhas"]);

  expect((await capability("favorites.remove", { id: "trilhas" }, ana)).value).toEqual({ favorited: false });
  expect((await capability("favorites.status", { id: "trilhas" }, ana)).value).toEqual({ favorited: false });
  expect((await capability("favorites.status", { id: "trilhas" }, bia)).value).toEqual({ favorited: true });
  expect((await capability("favorites.mine", null, { actor: undefined })).error).toBe("AdvertiserProfileAccessError");
});

test("a Business the catalog does not show cannot be favorited, and deleting a Business deletes its favorites", async () => {
  await seedBusinesses("trilhas", "bolos");
  await call({ action: "importRecords", records: [{ ...profile("hidden"), body: { ...profile("hidden").body, contacts: [] } }] });
  expect((await capability("favorites.add", { id: "hidden" }, ana)).error).toBe("AdvertiserProfileAccessError");
  expect((await capability("favorites.add", { id: "missing" }, ana)).error).toBe("AdvertiserProfileAccessError");
  await capability("favorites.add", { id: "trilhas" }, ana);
  await capability("favorites.add", { id: "bolos" }, ana);

  expect((await call({ action: "transaction", remove: [{ kind: "profile", id: "trilhas" }] })).error).toBeUndefined();

  expect(await favoriteRows()).toEqual([{ user_id: "ana", profile_id: "bolos", created_at: now }]);
});
