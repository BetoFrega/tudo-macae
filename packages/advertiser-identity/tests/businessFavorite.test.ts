import { describe, expect, test } from "vitest";
import { createBusinessFavorites } from "../businessFavorite";
import { AdvertiserProfileAccessError } from "../advertiserProfiles";
import type { AdvertiserProfileData } from "../model";

function business(id: string, fields: Partial<AdvertiserProfileData> = {}): AdvertiserProfileData {
  return { id, userId: `owner-of-${id}`, title: id, description: "", contacts: [{ number: "22999999999", isWhatsapp: true }], activityAreas: [{ categoryId: "food", subcategoryId: "cakes" }], createdAt: 1, updatedAt: 1, ...fields };
}

function favoritesOf(profiles: AdvertiserProfileData[]) {
  const rows: { userId: string; businessId: string; createdAt: number }[] = [];
  let clock = 0;
  const favorites = createBusinessFavorites({
    store: {
      getBusiness: async id => profiles.find(profile => profile.id === id) ?? null,
      add: async (favorite) => {
        if (!rows.some(row => row.userId === favorite.userId && row.businessId === favorite.businessId)) rows.push(favorite);
      },
      remove: async ({ userId, businessId }) => {
        rows.splice(0, rows.length, ...rows.filter(row => row.userId !== userId || row.businessId !== businessId));
      },
      has: async ({ userId, businessId }) => rows.some(row => row.userId === userId && row.businessId === businessId),
      newest: async (userId, limit) => rows.filter(row => row.userId === userId).sort((a, b) => b.createdAt - a.createdAt).slice(0, limit)
        .map(row => profiles.find(profile => profile.id === row.businessId)).filter(profile => profile !== undefined),
    },
    activityAreas: { isActive: async area => area.subcategoryId !== "retired" },
    now: () => ++clock,
  });
  return { favorites, rows };
}

describe("Business favorites", () => {
  test("favoriting stores one favorite per account and Business with the time it was first favorited", async () => {
    const { favorites, rows } = favoritesOf([business("trilhas")]);
    expect(await favorites.favorite({ userId: "ana", businessId: "trilhas" })).toEqual({ favorited: true });
    expect(await favorites.favorite({ userId: "ana", businessId: "trilhas" })).toEqual({ favorited: true });
    expect(rows).toEqual([{ userId: "ana", businessId: "trilhas", createdAt: 1 }]);
    expect(await favorites.isFavorite({ userId: "ana", businessId: "trilhas" })).toEqual({ favorited: true });
    expect(await favorites.isFavorite({ userId: "bia", businessId: "trilhas" })).toEqual({ favorited: false });
  });

  test("refuses a Business the public catalog does not show", async () => {
    const { favorites, rows } = favoritesOf([business("no-contact", { contacts: [] }), business("claimable", { claimable: true })]);
    for (const businessId of ["no-contact", "claimable", "missing"])
      await expect(favorites.favorite({ userId: "ana", businessId })).rejects.toEqual(new AdvertiserProfileAccessError("not-found"));
    expect(rows).toEqual([]);
  });

  test("unfavoriting removes only that account's favorite", async () => {
    const { favorites } = favoritesOf([business("trilhas")]);
    await favorites.favorite({ userId: "ana", businessId: "trilhas" });
    await favorites.favorite({ userId: "bia", businessId: "trilhas" });
    expect(await favorites.unfavorite({ userId: "ana", businessId: "trilhas" })).toEqual({ favorited: false });
    expect(await favorites.isFavorite({ userId: "ana", businessId: "trilhas" })).toEqual({ favorited: false });
    expect(await favorites.isFavorite({ userId: "bia", businessId: "trilhas" })).toEqual({ favorited: true });
  });

  test("lists the account's favorites newest first, leaving out Businesses the catalog no longer shows", async () => {
    const profiles = [business("trilhas"), business("bolos"), business("moved")];
    const { favorites } = favoritesOf(profiles);
    for (const businessId of ["trilhas", "moved", "bolos"]) await favorites.favorite({ userId: "ana", businessId });
    await favorites.favorite({ userId: "bia", businessId: "trilhas" });
    profiles[2] = { ...profiles[2]!, activityAreas: [{ categoryId: "food", subcategoryId: "retired" }] };
    expect((await favorites.listMine({ userId: "ana" })).map(item => item.id)).toEqual(["bolos", "trilhas"]);
  });
});
