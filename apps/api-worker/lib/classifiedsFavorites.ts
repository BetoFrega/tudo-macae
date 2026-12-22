import { z } from "zod";
import { AdvertiserProfileAccessError } from "@tudomacae/advertiser-identity/advertiserProfiles";
import { createBusinessFavorites } from "@tudomacae/advertiser-identity/businessFavorite";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import { createClassifiedsFavoriteStore } from "./db/classifiedsFavorites";
import { activityAreaActive } from "./db/classifiedsSupport";
import type { ClassifiedsActor } from "./classifiedsCapabilities";

const business = z.strictObject({ id: z.string().min(1).max(128) });

/** Every operation acts on the signed-in account; no input names an account. */
export function createClassifiedsFavorites(dependencies: {
  persistence: ClassifiedsPersistence; database?: D1Database; photoUrl?: (path: string) => string; now(): number;
  /** Only an explicit `true` opens favorites; off, absent or failing, every operation answers as if the feature did not exist. */
  released?: (() => Promise<boolean>) | undefined;
}) {
  async function favorites() {
    if (await dependencies.released?.().catch(() => false) !== true) throw new AdvertiserProfileAccessError("not-found");
    const { persistence, database } = dependencies;
    if (!database) throw new Error("Favorites need the Classifieds database.");
    return createBusinessFavorites({
      store: createClassifiedsFavoriteStore({ database, persistence, photoUrl: dependencies.photoUrl }),
      activityAreas: { isActive: area => activityAreaActive(persistence, area) }, now: dependencies.now,
    });
  }
  const favorite = (input: unknown, actor: ClassifiedsActor) => ({ userId: actor.uid, businessId: business.parse(input).id });
  return {
    async read(operation: string, input: unknown, actor: ClassifiedsActor) {
      if (operation === "favorites.mine") return (await favorites()).listMine({ userId: actor.uid });
      if (operation === "favorites.status") return (await favorites()).isFavorite(favorite(input, actor));
    },
    async write(operation: string, input: unknown, actor: ClassifiedsActor) {
      if (operation === "favorites.add") return (await favorites()).favorite(favorite(input, actor));
      if (operation === "favorites.remove") return (await favorites()).unfavorite(favorite(input, actor));
    },
  };
}
