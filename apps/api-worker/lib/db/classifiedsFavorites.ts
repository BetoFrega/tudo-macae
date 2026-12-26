import type { BusinessFavoriteStore } from "@tudomacae/advertiser-identity/businessFavorite";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import { profileData } from "./classifiedsSupport";

const storedProfile = "SELECT 1 FROM classifieds_records WHERE kind = 'profile' AND namespace = '' AND id = ?";

export function createClassifiedsFavoriteStore(dependencies: { database: D1Database; persistence: ClassifiedsPersistence; photoUrl?: (path: string) => string }): BusinessFavoriteStore {
  const { database, photoUrl } = dependencies;
  return {
    async getBusiness(id) {
      const record = await dependencies.persistence.read("profile", id);
      return record ? profileData(record, photoUrl) : null;
    },
    async add({ userId, businessId, createdAt }) {
      // One statement, so a Business deleted after `getBusiness` leaves no favorite behind.
      await database.prepare(`INSERT INTO classifieds_favorites (user_id, profile_id, created_at) SELECT ?, ?, ? WHERE EXISTS (${storedProfile})
        ON CONFLICT (user_id, profile_id) DO NOTHING`).bind(userId, businessId, createdAt, businessId).run();
    },
    async remove({ userId, businessId }) {
      await database.prepare("DELETE FROM classifieds_favorites WHERE user_id = ? AND profile_id = ?").bind(userId, businessId).run();
    },
    async has({ userId, businessId }) {
      return await database.prepare("SELECT 1 FROM classifieds_favorites WHERE user_id = ? AND profile_id = ?").bind(userId, businessId).first() !== null;
    },
    async newest(userId, limit) {
      const { results } = await database.prepare(`SELECT records.id, records.body, records.version FROM classifieds_favorites favorites
        JOIN classifieds_records records ON records.kind = 'profile' AND records.namespace = '' AND records.id = favorites.profile_id
        WHERE favorites.user_id = ? ORDER BY favorites.created_at DESC, favorites.profile_id LIMIT ?`).bind(userId, limit).all<{ id: string; body: string; version: string }>();
      return results.map(row => profileData({ kind: "profile", id: row.id, body: JSON.parse(row.body), version: row.version }, photoUrl));
    },
  };
}

/** Business deletion removes its favorites through the `classifieds_profile_favorites` trigger; the manual account deletion in `docs/agents/account-deletion.md` runs this statement. */
export async function deleteAccountFavorites(database: D1Database, userId: string) {
  await database.prepare("DELETE FROM classifieds_favorites WHERE user_id = ?").bind(userId).run();
}
