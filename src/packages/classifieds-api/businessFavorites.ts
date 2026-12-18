import type { createBusinessFavorites } from "@tudomacae/advertiser-identity/businessFavorite";
import { route } from "./route";

type Favorites = ReturnType<typeof createBusinessFavorites>;

/** The Worker takes the account from the session; callers name only the Business. */
export const businessFavorites = {
  status: route<(businessId: string) => ReturnType<Favorites["isFavorite"]>>("favorites.status", businessId => ({ id: businessId })),
  listMine: route<() => ReturnType<Favorites["listMine"]>>("favorites.mine", () => null),
  add: route<(businessId: string) => ReturnType<Favorites["favorite"]>>("favorites.add", businessId => ({ id: businessId }), true),
  remove: route<(businessId: string) => ReturnType<Favorites["unfavorite"]>>("favorites.remove", businessId => ({ id: businessId }), true),
};
