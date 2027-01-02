import type { AutomaticBusinessTypePorts, BusinessTypeRequestStore } from "@tudomacae/advertiser-identity/businessTypeRequest";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import { profileData } from "./classifiedsSupport";

const storedProfile = "SELECT 1 FROM classifieds_records WHERE kind = 'profile' AND namespace = '' AND id = ?";

export function createClassifiedsBusinessTypeRequestStore(dependencies: { database: D1Database; persistence: ClassifiedsPersistence }): BusinessTypeRequestStore {
  const { database } = dependencies;
  return {
    async businessOwner(id) {
      const record = await dependencies.persistence.read("profile", id);
      const profile = record ? profileData(record) : null;
      return profile?.identityType === "business" ? profile.userId : undefined;
    },
    async save({ businessId, text, requestedAt }) {
      // One statement, so a page deleted after `businessOwner` leaves no request behind.
      // A batch is one transaction: the answer is about the row this write replaced.
      const [waiting, saved] = await database.batch([
        database.prepare("SELECT 1 FROM classifieds_business_type_requests WHERE profile_id = ? AND closed_at IS NULL").bind(businessId),
        database.prepare(`INSERT INTO classifieds_business_type_requests (profile_id, text, requested_at) SELECT ?, ?, ? WHERE EXISTS (${storedProfile})
        ON CONFLICT (profile_id) DO UPDATE SET text = excluded.text, requested_at = excluded.requested_at, closed_at = NULL`).bind(businessId, text, requestedAt, businessId),
      ]);
      return !waiting!.results.length && saved!.meta.changes > 0;
    },
    async pending(limit) {
      const { results } = await database.prepare(`SELECT records.id, records.body, records.version, requests.text, requests.requested_at FROM classifieds_business_type_requests requests
        JOIN classifieds_records records ON records.kind = 'profile' AND records.namespace = '' AND records.id = requests.profile_id
        WHERE requests.closed_at IS NULL AND json_extract(records.body, '$.trashedAt') IS NULL
        ORDER BY requests.requested_at, requests.profile_id LIMIT ?`).bind(limit)
        .all<{ id: string; body: string; version: string; text: string; requested_at: number }>();
      return results.map((row) => {
        const profile = profileData({ kind: "profile", id: row.id, body: JSON.parse(row.body), version: row.version });
        return { businessId: row.id, businessName: profile.title, activityAreas: profile.activityAreas ?? [], text: row.text, requestedAt: row.requested_at };
      });
    },
    async waiting(businessId) {
      const [record, row] = await Promise.all([
        dependencies.persistence.read("profile", businessId),
        database.prepare("SELECT text, requested_at FROM classifieds_business_type_requests WHERE profile_id = ? AND closed_at IS NULL").bind(businessId).first<{ text: string; requested_at: number }>(),
      ]);
      const profile = record ? profileData(record) : null;
      if (!row || !profile?.userId || profile.trashedAt !== undefined) return undefined;
      return { businessId, ownerId: profile.userId, businessName: profile.title, activityAreas: profile.activityAreas ?? [], text: row.text, requestedAt: row.requested_at };
    },
    async close({ businessId, closedAt, requestedAt }) {
      await database.prepare("UPDATE classifieds_business_type_requests SET closed_at = ?1 WHERE profile_id = ?2 AND closed_at IS NULL AND (?3 IS NULL OR requested_at = ?3)")
        .bind(closedAt, businessId, requestedAt ?? null).run();
    },
  };
}

/** A claim without a type is one whose creation is still running or was not recorded. */
export function createClassifiedsCreatedTypeStore(database: D1Database): AutomaticBusinessTypePorts["createdTypes"] {
  return {
    async has(businessId) {
      return await database.prepare("SELECT 1 FROM classifieds_business_type_created WHERE profile_id = ?").bind(businessId).first() !== null;
    },
    async claim({ businessId, text, createdAt }) {
      const { meta } = await database.prepare(`INSERT OR IGNORE INTO classifieds_business_type_created (profile_id, text, created_at) SELECT ?, ?, ? WHERE EXISTS (${storedProfile})`)
        .bind(businessId, text, createdAt, businessId).run();
      return meta.changes > 0;
    },
    async keep(businessId, { area, previousAreas }) {
      await database.prepare("UPDATE classifieds_business_type_created SET category_id = ?, subcategory_id = ?, previous_areas = ? WHERE profile_id = ?")
        .bind(area.categoryId, area.subcategoryId, JSON.stringify(previousAreas), businessId).run();
    },
    async release(businessId) {
      await database.prepare("DELETE FROM classifieds_business_type_created WHERE profile_id = ?").bind(businessId).run();
    },
  };
}
