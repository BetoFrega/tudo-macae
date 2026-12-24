import {
  createRoleAdministration,
  type ClaimPatch,
} from "@tudomacae/authentication/claims";
import { advertiserProfileAuditRetentionMs } from "@tudomacae/advertiser-identity/administration";
import type { HistorySource } from "@tudomacae/advertiser-identity/administrativeHistory";
import { TRPCError } from "@trpc/server";
import z from "zod";

type RoleChangeRow = { id: string; actorId: string; targetId: string; admin: number | null; editor: number | null; createdAt: number };
const role = (name: "admin" | "editor", value: number | null) => (value === null ? {} : { [name]: value === 1 });

/** Role changes newest first; a position is the creation time and id of the last one read. */
export function createRoleChangeHistory(database: D1Database): HistorySource {
  return {
    async read({ after, limit }) {
      const [createdAt, id] = after === undefined ? [Number.MAX_SAFE_INTEGER, ""] : z.tuple([z.number(), z.string()]).parse(JSON.parse(after));
      const { results } = await database
        .prepare("SELECT id,actorId,targetId,admin,editor,createdAt FROM role_change WHERE (createdAt,id)<(?,?) ORDER BY createdAt DESC,id DESC LIMIT ?")
        .bind(createdAt, id, limit + 1)
        .all<RoleChangeRow>();
      return {
        more: results.length > limit,
        items: results.slice(0, limit).map(row => ({ position: JSON.stringify([row.createdAt, row.id]), record: {
          id: row.id, at: row.createdAt, operation: "roles_changed", actorId: row.actorId,
          target: { kind: "account", id: row.targetId }, roles: { ...role("admin", row.admin), ...role("editor", row.editor) },
        } })),
      };
    },
  };
}

/** Resolves with whether the change granted or revoked administration; a patch that changes no role records nothing. */
export async function updateIdentityRoles(
  database: D1Database,
  actor: string,
  uid: string,
  patch: ClaimPatch,
  recorded: boolean,
) {
  let administratorChanged = false;
  const roles = createRoleAdministration({
    async updateClaims(target, apply, revoke) {
      for (let attempt = 0; attempt < 5; attempt++) {
        const row = await database
          .prepare("SELECT claims FROM user WHERE id=?")
          .bind(target)
          .first<{ claims: string }>();
        if (!row) throw new TRPCError({ code: "NOT_FOUND" });
        const current = z
          .record(z.string(), z.unknown())
          .parse(JSON.parse(row.claims));
        const next = apply(current);
        const claims = JSON.stringify(next);
        const now = Date.now();
        const changed = (name: "admin" | "editor") => ((current[name] === true) === (next[name] === true) ? null : Number(next[name] === true));
        const [admin, editor] = [changed("admin"), changed("editor")];
        const statements = [
          database
            .prepare(
              `UPDATE user SET claims=?,updatedAt=? WHERE id=? AND claims=? AND EXISTS (SELECT 1 FROM user actor WHERE actor.id=? AND actor.disabled=0 AND json_type(actor.claims,'$.admin')='true')`,
            )
            .bind(claims, now, target, row.claims, actor),
        ];
        // changes() still counts the UPDATE here, so the record exists exactly when the role changed.
        if (recorded && (admin !== null || editor !== null))
          statements.push(
            database
              .prepare("INSERT INTO role_change (id,actorId,targetId,admin,editor,createdAt,expiresAt) SELECT ?,?,?,?,?,?,? WHERE changes()=1")
              .bind(crypto.randomUUID(), actor, target, admin, editor, now, now + advertiserProfileAuditRetentionMs),
          );
        if (revoke)
          statements.push(
            database
              .prepare("DELETE FROM session WHERE userId=? AND changes()=1")
              .bind(target),
          );
        const result = await database.batch(statements);
        if (result[0].meta.changes === 1) {
          administratorChanged = admin !== null;
          return;
        }
        const administrator = await database
          .prepare(
            "SELECT id FROM user WHERE id=? AND disabled=0 AND json_type(claims,'$.admin')='true'",
          )
          .bind(actor)
          .first();
        if (!administrator) throw new TRPCError({ code: "FORBIDDEN" });
      }
      throw new TRPCError({
        code: "CONFLICT",
        message: "Concurrent role update",
      });
    },
  });
  await roles.updateFor({ uid: actor, isAdmin: true }, uid, patch);
  return { administratorChanged };
}
