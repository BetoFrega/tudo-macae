import { strict as assert } from "node:assert";
import type { createBusinessFavorites } from "../businessFavorite";
export async function run(module: { createBusinessFavorites: typeof createBusinessFavorites }) {
  const business = { id: "business", title: "Negócio", userId: "owner", description: "", contacts: [{ number: "22999999999", isWhatsapp: true }], activityAreas: [{ categoryId: "c", subcategoryId: "s" }], createdAt: 1, updatedAt: 1 };
  const stored = new Set<string>();
  const favorites = module.createBusinessFavorites({
    store: {
      getBusiness: async id => (id === business.id ? business : null),
      add: async ({ businessId }) => { stored.add(businessId); },
      remove: async ({ businessId }) => { stored.delete(businessId); },
      has: async ({ businessId }) => stored.has(businessId),
      newest: async () => [...stored].map(() => business),
    },
    activityAreas: { isActive: async () => true },
    now: () => 1,
  });
  const favorite = { userId: "account", businessId: "business" };
  assert.deepEqual(await favorites.favorite(favorite), { favorited: true });
  assert.deepEqual(await favorites.isFavorite(favorite), { favorited: true });
  assert.deepEqual((await favorites.listMine({ userId: "account" })).map(item => item.id), ["business"]);
  assert.deepEqual(await favorites.unfavorite(favorite), { favorited: false });
}
