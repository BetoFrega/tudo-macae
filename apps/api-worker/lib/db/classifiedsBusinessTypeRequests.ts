import type { AutomaticBusinessTypePorts, BusinessTypeDecisionPorts, BusinessTypeRequestStore } from "@tudomacae/advertiser-identity/businessTypeRequest";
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

/** Appends to the history of answers; nothing here changes or removes a row. */
export function createClassifiedsBusinessTypeAnswerStore(database: D1Database): { createdTypes: AutomaticBusinessTypePorts["createdTypes"]; record: BusinessTypeDecisionPorts["record"] } {
  const storedPage = "EXISTS (SELECT 1 FROM classifieds_records WHERE kind = 'profile' AND namespace = '' AND id = ?1)";
  // A page has a created type while it has more claims than claims given up.
  const claims = "SELECT total(event = 'creating') - total(event = 'failed') FROM classifieds_business_type_answers WHERE profile_id = ?1";
  const add = "INSERT INTO classifieds_business_type_answers (profile_id, requested_at, event, at, text, answered_by, category_id, subcategory_id, created_type, previous_areas)";
  return {
    createdTypes: {
      async has(businessId) {
        return (await database.prepare(`SELECT (${claims}) AS held`).bind(businessId).first<{ held: number }>())!.held > 0;
      },
      async claim({ businessId, requestedAt, text, at }) {
        // One statement: D1 serializes writes, so two requests at once cannot both find the page free.
        const { meta } = await database.prepare(`${add} SELECT ?1, ?2, 'creating', ?3, ?4, 'site', NULL, NULL, NULL, NULL WHERE (${claims}) = 0 AND ${storedPage}`)
          .bind(businessId, requestedAt, at, text).run();
        return meta.changes > 0;
      },
      async created({ businessId, requestedAt, text, at }, area) {
        await database.prepare(`${add} SELECT ?1, ?2, 'created', ?3, ?4, 'site', ?5, ?6, 1, NULL WHERE ${storedPage}`)
          .bind(businessId, requestedAt, at, text, area.categoryId, area.subcategoryId).run();
      },
      async release({ businessId, requestedAt, text, at }) {
        // A page deleted since the claim keeps nothing of what its owner wrote.
        await database.prepare(`${add} SELECT ?1, ?2, 'failed', ?3, ?4, 'site', NULL, NULL, NULL, NULL WHERE ${storedPage}`)
          .bind(businessId, requestedAt, at, text).run();
      },
    },
    async record({ businessId, requestedAt, answeredAt, answeredBy, text, area, createdType, previousAreas }) {
      await database.prepare(`${add} SELECT ?1, ?2, 'answered', ?3, ?4, ?5, ?6, ?7, ?8, ?9 WHERE ${storedPage}`)
        .bind(businessId, requestedAt, answeredAt, text, answeredBy, area.categoryId, area.subcategoryId, createdType ? 1 : 0, JSON.stringify(previousAreas)).run();
    },
  };
}
