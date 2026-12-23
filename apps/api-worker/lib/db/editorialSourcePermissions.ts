import { z } from "zod";
import type { EditorialPersistence } from "@tudomacae/editorial-persistence";
import { parseStoredMedia } from "./editorialMedia";

const permissionSchema = z.looseObject({ capability: z.enum(["factualResearch", "monitoring", "reproduction", "mediaUse"]), validFrom: z.number(), expiresAt: z.number() });
const revocationSchema = z.looseObject({ revokedAt: z.number() });

/**
 * Source Permissions belong to the retired Redação and reach the D1 only as imported `legacy` records,
 * so nothing here grants or revokes them; reads outside a transaction cannot race a writer.
 */
export function createLegacySourcePermissions(persistence: Pick<EditorialPersistence, "read">) {
  return {
    async hasMediaUsePermission(permissionId: string, at: number) {
      if (!permissionId || permissionId.length > 500 || permissionId.includes("/")) return false;
      const [permissionRecord, revocationRecord] = await Promise.all([
        persistence.read("legacy", permissionId, "news_source_permissions"),
        persistence.read("legacy", permissionId, "news_source_permission_revocations"),
      ]);
      if (!permissionRecord) return false;
      const permission = parseStoredMedia(permissionSchema, permissionRecord.body);
      const revocation = revocationRecord ? parseStoredMedia(revocationSchema, revocationRecord.body) : undefined;
      return permission.capability === "mediaUse"
        && permission.validFrom <= at && at < permission.expiresAt
        && !(revocation && revocation.revokedAt <= at);
    },
  };
}
