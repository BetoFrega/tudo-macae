import type { ClassifiedsPersistence, RecordQuery } from "@tudomacae/classifieds-persistence";
import { syntheticJourneyActorId } from "../humanChallenge";
import { identifier, type D1Statements } from "./classifiedsD1Statements";

export type Filter = { where: string[]; bindings: (string | number)[] };

const withoutOwnHide = "json_type(body, '$.moderation') IS NULL";
/** INDEXED BY fails the statement instead of silently scanning every profile. */
export const publiclyVisibleAd = `${withoutOwnHide} AND (profile_id IS NULL OR profile_id NOT IN (
  SELECT id FROM classifieds_records INDEXED BY classifieds_hidden_profile WHERE kind = 'profile' AND json_type(body, '$.moderation') IS NOT NULL
))`;
/** Reads by path into the stored body, so an image that is not an object is skipped instead of failing the page. */
export const adPhotoColumns = `kind, namespace, id, version, source_version, json_object('createdAt', json_extract(body, '$.createdAt'), 'images', json((
  SELECT json_group_array(json_object('path', json_extract(body, image.fullkey || '.path'))) FROM json_each(body, '$.images') image
  WHERE json_type(body, image.fullkey || '.path') = 'text' AND json_type(body, image.fullkey || '.pending') IS NOT 'true'
))) AS body`;
/** An audit without `createdAt` has no place in the order. Identity deletions predate audit namespaces, so they are told apart by their operation. The production journey deletes its own test data every day. */
const administrativeHistory = `json_type(body, '$.createdAt') IS NOT NULL AND (namespace IN ('content_moderation', 'business_claim_review')
  OR (namespace = 'advertiser_profile_administrative_activity' AND json_extract(body, '$.operation') = 'delete')
  OR (namespace = '' AND json_extract(body, '$.operation') = 'deleteIdentity'))
  AND coalesce(json_extract(body, '$.actorId'), '') <> '${syntheticJourneyActorId}'`;

function addVisibilityFilters(filter: Filter, query: RecordQuery) {
  if (query.id !== undefined || query.publiclyVisible || query.withoutOwnHide) {
    if (query.kind !== "ad") throw new TypeError("Filtro de anúncio inválido.");
  }
  if (query.id !== undefined) {
    filter.where.push("namespace = '' AND id = ?");
    filter.bindings.push(identifier(query.id));
  }
  if (query.publiclyVisible) filter.where.push(publiclyVisibleAd);
  if (query.withoutOwnHide) filter.where.push(withoutOwnHide);
}

function assertPhotosOnly({ photosOnly, kind, advertiserOwnerId }: RecordQuery) {
  if (photosOnly && (kind !== "ad" || advertiserOwnerId !== undefined)) throw new TypeError("Consulta de fotos inválida.");
}

function addHistoryFilter(filter: Filter, query: RecordQuery) {
  if (!query.administrativeHistory) return;
  if (query.kind !== "audit") throw new TypeError("Histórico exige auditorias.");
  filter.where.push(administrativeHistory);
}

/** One binding whatever the number of photos, which D1 limits per statement. */
function addPhotoFilters(filter: Filter, { keptAnyOf, photosAnyOf }: RecordQuery) {
  for (const [list, photos] of [["$.closed.kept", keptAnyOf], ["$.photos", photosAnyOf]] as const) {
    if (!photos) continue;
    filter.where.push(`EXISTS (SELECT 1 FROM json_each(body, '${list}') WHERE value IN (SELECT value FROM json_each(?)))`);
    filter.bindings.push(JSON.stringify(photos));
  }
}

function addAuditFilters(filter: Filter, query: RecordQuery) {
  const { kind, namespace, auditedContent, openReports, restoredSince, reportedBy } = query;
  const before = filter.where.length;
  addPhotoFilters(filter, query);
  if (openReports) filter.where.push("json_type(body, '$.closed') IS NULL");
  if (auditedContent) {
    filter.where.push("json_extract(body, '$.targetKind') = ? AND json_extract(body, '$.targetId') = ?");
    filter.bindings.push(auditedContent.kind, identifier(auditedContent.id));
  }
  if (reportedBy !== undefined) {
    filter.where.push("json_extract(body, '$.reporter.accountId') = ?");
    filter.bindings.push(identifier(reportedBy));
  }
  if (restoredSince !== undefined) {
    filter.where.push("json_extract(body, '$.operation') IN ('restore', 'restore_photos') AND json_extract(body, '$.createdAt') >= ?");
    filter.bindings.push(restoredSince);
  }
  if (filter.where.length > before && (kind !== "audit" || namespace === undefined)) throw new TypeError("Filtro de auditoria inválido.");
}

export function addModerationFilters(filter: Filter, query: RecordQuery) {
  assertPhotosOnly(query);
  addVisibilityFilters(filter, query);
  addHistoryFilter(filter, query);
  addAuditFilters(filter, query);
}

export function createD1AuditCount({ sql, batch }: D1Statements): ClassifiedsPersistence["countAudits"] {
  return async (query) => {
    const filter: Filter = { where: ["kind = 'audit' AND namespace = ?"], bindings: [identifier(query.namespace)] };
    addAuditFilters(filter, { kind: "audit", ...query });
    const [result] = await batch([sql(`SELECT count(*) total FROM classifieds_records WHERE ${filter.where.join(" AND ")}`, ...filter.bindings)], "read");
    return (result!.results[0] as { total: number }).total;
  };
}
