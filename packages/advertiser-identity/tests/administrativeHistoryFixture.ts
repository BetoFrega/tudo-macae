import type { AdministrativeHistoryRecord, HistorySource } from "../administrativeHistory";

export const historyRecord = (id: string, at: number, kind: "business" | "account" = "business"): AdministrativeHistoryRecord =>
  ({ id, at, operation: kind === "account" ? "roles_changed" : "hide", actorId: "admin", target: { kind, id: `target-${id}` } });

/** Newest-first records whose position is their index. */
export function historySource(records: AdministrativeHistoryRecord[]): HistorySource {
  return { async read({ after, limit }) {
    const start = after === undefined ? 0 : Number(after) + 1;
    return { items: records.slice(start, start + limit).map((record, index) => ({ record, position: String(start + index) })), more: records.length > start + limit };
  } };
}
