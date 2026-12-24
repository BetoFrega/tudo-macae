import type { RecordQuery } from "@tudomacae/classifieds-persistence";
import { syntheticJourneyActorId } from "../humanChallenge";
import { identifier } from "./classifiedsD1Statements";

export type Filter = { where: string[]; bindings: (string | number)[] };

const withoutOwnHide = "json_type(body, '$.moderation') IS NULL";
/** INDEXED BY fails the statement instead of silently scanning every profile. */
export const publiclyVisibleAd = `${withoutOwnHide} AND (profile_id IS NULL OR profile_id NOT IN (
  SELECT id FROM classifieds_records INDEXED BY classifieds_hidden_profile WHERE kind = 'profile' AND json_type(body, '$.moderation') IS NOT NULL
))`;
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

function addHistoryFilter(filter: Filter, query: RecordQuery) {
  if (!query.administrativeHistory) return;
  if (query.kind !== "audit") throw new TypeError("Histórico exige auditorias.");
  filter.where.push(administrativeHistory);
}

function addAuditFilters(filter: Filter, { kind, namespace, auditedContent, openReports, keptIntimateReportsOf, restoredSince }: RecordQuery) {
  const before = filter.where.length;
  if (openReports) filter.where.push("json_type(body, '$.closed') IS NULL");
  if (auditedContent) {
    filter.where.push("json_extract(body, '$.targetKind') = ? AND json_extract(body, '$.targetId') = ?");
    filter.bindings.push(auditedContent.kind, identifier(auditedContent.id));
  }
  if (keptIntimateReportsOf !== undefined) {
    filter.where.push("json_extract(body, '$.category') = 'intimate' AND json_extract(body, '$.closed.outcome') = 'kept' AND json_extract(body, '$.reporter.accountId') = ?");
    filter.bindings.push(keptIntimateReportsOf);
  }
  if (restoredSince !== undefined) {
    filter.where.push("json_extract(body, '$.operation') = 'restore' AND json_extract(body, '$.createdAt') >= ?");
    filter.bindings.push(restoredSince);
  }
  if (filter.where.length > before && (kind !== "audit" || namespace === undefined)) throw new TypeError("Filtro de auditoria inválido.");
}

export function addModerationFilters(filter: Filter, query: RecordQuery) {
  addVisibilityFilters(filter, query);
  addHistoryFilter(filter, query);
  addAuditFilters(filter, query);
}
