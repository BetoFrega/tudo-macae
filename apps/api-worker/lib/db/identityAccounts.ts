import z from "zod";
import { isSyntheticJourneyEmail, syntheticJourneyDomain } from "../humanChallenge";
export type IdentityRow = {
  id: string;
  name: string;
  email: string;
  emailVerified: number;
  disabled: number;
  claims: string;
  createdAt: number | string;
  lastSignIn: number | null;
};
export function identityAccount(row: IdentityRow) {
  return {
    uid: row.id,
    displayName: row.name || undefined,
    email: row.email,
    emailVerified: !!row.emailVerified,
    disabled: !!row.disabled,
    claims: z.record(z.string(), z.unknown()).parse(JSON.parse(row.claims)),
    createdAt:
      typeof row.createdAt === "number"
        ? row.createdAt
        : Date.parse(row.createdAt),
    lastSignIn: row.lastSignIn ?? undefined,
  };
}
export async function readIdentityAccount(database: D1Database, uid: string) {
  const row = await database
    .prepare(
      "SELECT id,name,email,emailVerified,disabled,claims,createdAt,lastSignIn FROM user WHERE id=?",
    )
    .bind(uid)
    .first<IdentityRow>();
  if (!row) return null;
  return identityAccount(row);
}

/** Admin, editor and production-journey accounts are internal: supply metrics leave them out; ids leave only as set membership. */
export async function readInternalAccountIds(database: D1Database): Promise<Set<string>> {
  const { results } = await database
    .prepare("SELECT id FROM user WHERE json_extract(claims,'$.admin')=1 OR json_extract(claims,'$.editor')=1 OR email LIKE ?")
    .bind(`%${syntheticJourneyDomain}`)
    .all<{ id: string }>();
  return new Set(results.map(row => row.id));
}

/** Where new claim requests are announced: every active administrator. The role is granted by hand, so the address needs no confirmation flag. */
export async function readAdministratorEmails(database: D1Database): Promise<string[]> {
  const { results } = await database
    .prepare("SELECT email FROM user WHERE json_extract(claims,'$.admin')=1 AND disabled=0 AND email<>'' ORDER BY email")
    .all<{ email: string }>();
  return results.map(row => row.email);
}

/** Names and addresses of the accounts that still exist among `ids`. */
export async function readAccountNames(database: D1Database, ids: string[]): Promise<Map<string, { name?: string; email: string }>> {
  if (!ids.length) return new Map();
  // One bound value keeps the statement within D1's parameter limit for any page size.
  const { results } = await database
    .prepare("SELECT id,name,email FROM user WHERE id IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(ids))
    .all<{ id: string; name: string; email: string }>();
  return new Map(results.map(row => [row.id, { ...(row.name ? { name: row.name } : {}), email: row.email }]));
}

/** Production-journey accounts created at or before `createdBefore`; `createdAt` is stored either as epoch ms or as text. */
export async function readExpiredSyntheticAccountIds(database: D1Database, createdBefore: number, limit: number): Promise<string[]> {
  const { results } = await database
    .prepare("SELECT id,name,email,emailVerified,disabled,claims,createdAt,lastSignIn FROM user WHERE email LIKE ? ORDER BY id")
    .bind(`%${syntheticJourneyDomain}`)
    .all<IdentityRow>();
  return results.map(identityAccount)
    .filter(account => isSyntheticJourneyEmail(account.email) && account.createdAt <= createdBefore)
    .slice(0, limit).map(account => account.uid);
}

/** The production-journey account with this address; any other address names none. */
export async function readSyntheticAccountId(database: D1Database, email: string): Promise<string | undefined> {
  if (!isSyntheticJourneyEmail(email)) return undefined;
  const row = await database.prepare("SELECT id FROM user WHERE lower(email)=lower(?) AND email LIKE ?").bind(email, `%${syntheticJourneyDomain}`).first<{ id: string }>();
  return row?.id;
}

/** Sessions, credentials and codes cascade with the user row; the e-mail guard keeps a real account out of reach. */
export async function deleteSyntheticAccount(database: D1Database, uid: string) {
  await database.prepare("DELETE FROM user WHERE id=? AND email LIKE ?").bind(uid, `%${syntheticJourneyDomain}`).run();
}

/** Statements bind at most 100 values; a longer id list is read in slices. */
const accountsPerRead = 90;

/** Address and confirmation of the enabled accounts among `ids`; disabled and unknown accounts are left out. */
export async function readContactableAccounts(database: D1Database, ids: readonly string[]): Promise<Map<string, { email: string; emailVerified: boolean }>> {
  const slices = Array.from({ length: Math.ceil(ids.length / accountsPerRead) }, (_, index) => ids.slice(index * accountsPerRead, (index + 1) * accountsPerRead));
  const rows = (await Promise.all(slices.map(async slice => (await database
    .prepare(`SELECT id,email,emailVerified FROM user WHERE disabled=0 AND id IN (${slice.map(() => "?").join(",")})`)
    .bind(...slice)
    .all<{ id: string; email: string; emailVerified: number }>()).results))).flat();
  return new Map(rows.map(row => [row.id, { email: row.email, emailVerified: Boolean(row.emailVerified) }]));
}
