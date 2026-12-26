import { expect, test } from "vitest";
import { authenticationDatabase, start } from "./authenticationRuntimeHarness";

const day = 24 * 60 * 60 * 1000;

test("hourly maintenance deletes sessions, codes and conversations expired for more than a day (TDM-016 v1)", async () => {
  const worker = await start();
  const database = await authenticationDatabase();
  const now = Date.now();
  await database.prepare("INSERT INTO user (id,name,email,createdAt,updatedAt) VALUES ('expiry','','expiry@example.com',0,0)").run();
  for (const [suffix, expiresAt] of [["old", now - day - 1], ["recent", now - 1]] as const) {
    await database.batch([
      database.prepare("INSERT INTO session (id,expiresAt,token,createdAt,updatedAt,userId) VALUES (?,?,?,0,0,'expiry')").bind(suffix, expiresAt, suffix),
      database.prepare("INSERT INTO verification (id,identifier,value,expiresAt,createdAt,updatedAt) VALUES (?,?,'expiry',?,0,0)").bind(suffix, suffix, expiresAt),
      database.prepare("INSERT INTO password_recovery (tokenHash,userId,recipient,expiresAt) VALUES (?,'expiry','expiry@example.com',?)").bind(suffix, expiresAt),
      database.prepare("INSERT INTO email_confirmation (tokenHash,userId,previousEmail,recipient,expiresAt) VALUES (?,'expiry','expiry@example.com','expiry@example.com',?)").bind(suffix, expiresAt),
      database.prepare("INSERT INTO support_conversation (id,lastIncomingAt,lastMessageAt,expiresAt) VALUES (?,0,0,?)").bind(suffix, expiresAt),
      database.prepare("INSERT INTO support_message (id,conversationId,kind,text,at) VALUES (?1,?1,'text','Oi',0)").bind(suffix),
      database.prepare("INSERT INTO role_change (id,actorId,targetId,admin,createdAt,expiresAt) VALUES (?,'expiry','expiry',1,0,?)").bind(suffix, expiresAt),
    ]);
  }

  expect(await (await worker.getWorker()).scheduled({ scheduledTime: new Date(now) })).toMatchObject({ outcome: "ok" });

  for (const [table, key] of [["session", "id"], ["verification", "id"], ["password_recovery", "tokenHash"], ["email_confirmation", "tokenHash"], ["role_change", "id"], ["support_conversation", "id"], ["support_message", "id"]]) {
    const rows = await database.prepare(`SELECT ${key} AS key FROM ${table} WHERE ${key} IN ('old','recent')`).all<{ key: string }>();
    expect(rows.results.map(row => row.key), table).toEqual(["recent"]);
  }
});
