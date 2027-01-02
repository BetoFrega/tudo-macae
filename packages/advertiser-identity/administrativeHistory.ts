import type { ModerationRule } from "@tudomacae/ads/types";
import { z } from "zod";

export type AdministrativeOperation =
  | "hide" | "restore" | "keep" | "request_review" | "delete_ad" | "delete_profile"
  | "close_reports" | "hide_photos" | "restore_photos" | "claim_approved" | "claim_rejected" | "roles_changed";

export interface AdministrativeHistoryRecord {
  /** Unique within its source. */
  id: string;
  at: number;
  operation: AdministrativeOperation;
  actorId: string;
  target: { kind: "business" | "ad" | "account"; id: string; title?: string };
  reason?: string;
  /** The rule a hide applied. */
  rule?: ModerationRule;
  /** Present for moderation and deletions by someone else: whether the owner had a notice to receive. */
  ownerNotified?: boolean;
  /** The law forbade telling the owner. */
  noticeWithheld?: true;
  /** The notice this decision sent did not reach everyone it was for. */
  noticeFailed?: true;
  /** Present for role changes: only the roles the change named. */
  roles?: { admin?: boolean; editor?: boolean };
}
export interface HistoryAccount { name?: string; email: string }
export interface AdministrativeHistoryEntry extends AdministrativeHistoryRecord {
  /** Absent when the account no longer exists or the system acted. */
  actor?: HistoryAccount;
  account?: HistoryAccount;
}
export interface AdministrativeHistoryPage { items: AdministrativeHistoryEntry[]; nextCursor?: string }

/** `after` is a position a record of the same source returned; records come newest first. */
export interface HistorySource {
  read(input: { after?: string; limit: number }): Promise<{ items: { record: AdministrativeHistoryRecord; position: string }[]; more: boolean }>;
}
/** 25 rows fit one page read of each source. */
export const administrativeHistoryPageSize = 25;
const cursorSchema = z.record(z.string(), z.string());

function decodeCursor(value: string | undefined): Record<string, string> {
  if (value === undefined) return {};
  try {
    return cursorSchema.parse(JSON.parse(Buffer.from(value, "base64url").toString("utf8")));
  }
  catch { throw new TypeError("Cursor inválido."); }
}

/** Merges independent audit sources newest first, keeping one position per source so no page repeats or skips an entry. */
export function createAdministrativeHistory(dependencies: {
  sources: Record<string, HistorySource>;
  accounts(ids: string[]): Promise<Map<string, HistoryAccount>>;
}) {
  return {
    async read(input: unknown): Promise<AdministrativeHistoryPage> {
      const { cursor } = z.object({ cursor: z.string().max(8192).optional() }).parse(input ?? {});
      const positions = decodeCursor(cursor);
      const pages = await Promise.all(Object.entries(dependencies.sources).map(async ([source, { read }]) => {
        const after = positions[source];
        const page = await read({ limit: administrativeHistoryPageSize, ...(after === undefined ? {} : { after }) });
        return { more: page.more, items: page.items.map(item => ({ ...item, source })) };
      }));
      const merged = pages.flatMap(page => page.items).sort((left, right) => right.record.at - left.record.at);
      const selected = merged.slice(0, administrativeHistoryPageSize);
      for (const { source, position } of selected) positions[source] = position;
      const ids = new Set(selected.flatMap(({ record }) => [record.actorId, ...(record.target.kind === "account" ? [record.target.id] : [])]));
      const accounts = await dependencies.accounts([...ids]);
      const more = merged.length > selected.length || pages.some(page => page.more);
      return {
        items: selected.map(({ record }) => {
          const actor = accounts.get(record.actorId);
          const account = record.target.kind === "account" ? accounts.get(record.target.id) : undefined;
          return { ...record, ...(actor ? { actor } : {}), ...(account ? { account } : {}) };
        }),
        ...(more ? { nextCursor: Buffer.from(JSON.stringify(positions), "utf8").toString("base64url") } : {}),
      };
    },
  };
}
