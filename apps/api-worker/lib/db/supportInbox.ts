import type { SupportInboxStore, SupportMessage, SupportMessageKind, SupportReplyStatus } from "@tudomacae/support-inbox";

type ConversationRow = { id: string; number: string | null; userId: string | null; name: string | null; lastIncomingAt: number; lastMessageAt: number; waitingSince: number | null };
type MessageRow = { id: string; kind: SupportMessageKind; text: string; at: number } & ({ status: null; authorId: null } | { status: SupportReplyStatus; authorId: string });

const message = (row: MessageRow): SupportMessage => ({
  id: row.id, at: row.at, text: row.text,
  ...(row.status === null ? { direction: "incoming", kind: row.kind } : { direction: "outgoing", status: row.status, authorId: row.authorId }),
});
const conversation = ({ id, number, name, lastIncomingAt, lastMessageAt, waitingSince }: ConversationRow) => ({ id, number, name, lastIncomingAt, lastMessageAt, waitingSince });

/**
 * The conversation of a person: ?1 is WhatsApp's id for them, ?2 their number. The number alone matches only while one side
 * has no id, because a number that changed hands keeps the history of its previous holder apart.
 */
const sameContact = "(userId=?1 OR (number=?2 AND (userId IS NULL OR ?1 IS NULL)))";
const contactConversation = `(SELECT id FROM support_conversation WHERE ${sameContact} ORDER BY userId IS ?1 DESC, lastMessageAt DESC LIMIT 1)`;

export function createSupportInboxStore(database: D1Database, newId: () => string): SupportInboxStore {
  const conversationId = async (sql: string, value: string) => (await database.prepare(sql).bind(value).first<{ id: string }>())?.id;
  return {
    async receive({ whatsappId, contact, name, kind, text, at }, keptUntil) {
      const [userId, number] = [contact.userId ?? null, contact.number ?? null];
      const [before, , stored] = await database.batch<{ waitingSince: number | null }>([
        database.prepare(`SELECT waitingSince FROM support_conversation WHERE id=${contactConversation}`).bind(userId, number),
        database.prepare(`INSERT INTO support_conversation (id,userId,number,lastIncomingAt,lastMessageAt,expiresAt) SELECT ?3,?1,?2,?4,?4,?5
          WHERE NOT EXISTS (SELECT 1 FROM support_conversation WHERE ${sameContact}) AND NOT EXISTS (SELECT 1 FROM support_message WHERE whatsappId=?6)`).bind(userId, number, newId(), at, keptUntil, whatsappId),
        database.prepare(`INSERT INTO support_message (id,conversationId,whatsappId,kind,text,at) SELECT ?3,${contactConversation},?4,?5,?6,?7
          WHERE NOT EXISTS (SELECT 1 FROM support_message WHERE whatsappId=?4)`).bind(userId, number, newId(), whatsappId, kind, text, at),
        // changes() still counts the message's INSERT here, so a redelivered message moves nothing.
        database.prepare(`UPDATE support_conversation SET userId=COALESCE(?1,userId), number=COALESCE(?2,number), name=COALESCE(?3,name), lastIncomingAt=MAX(lastIncomingAt,?4),
          lastMessageAt=MAX(lastMessageAt,?4), waitingSince=COALESCE(waitingSince,?4), expiresAt=MAX(expiresAt,?5) WHERE changes()=1 AND id=${contactConversation}`).bind(userId, number, name ?? null, at, keptUntil),
      ]);
      if (stored!.meta.changes !== 1 || typeof before!.results[0]?.waitingSince === "number") return undefined;
      return conversationId("SELECT conversationId AS id FROM support_message WHERE whatsappId=?", whatsappId);
    },
    async list(limit) {
      const { results } = await database.prepare(`SELECT c.*, m.id AS messageId, m.kind, m.text, m.status, m.authorId, m.at FROM support_conversation c
        JOIN support_message m ON m.position=(SELECT position FROM support_message WHERE conversationId=c.id ORDER BY at DESC, position DESC LIMIT 1)
        ORDER BY c.waitingSince IS NULL, c.waitingSince, c.lastMessageAt DESC, c.id LIMIT ?`).bind(limit).all<ConversationRow & Omit<MessageRow, "id"> & { messageId: string }>();
      return results.map(({ messageId, ...row }) => {
        const { lastIncomingAt: _, ...summary } = conversation(row);
        return { ...summary, last: message({ ...row, id: messageId } as MessageRow) };
      });
    },
    async read(id, limit) {
      const [found, messages] = await database.batch([
        database.prepare("SELECT * FROM support_conversation WHERE id=?").bind(id),
        database.prepare("SELECT id,kind,text,status,authorId,at FROM support_message WHERE conversationId=? ORDER BY at DESC, position DESC LIMIT ?").bind(id, limit),
      ]);
      const row = (found!.results as ConversationRow[])[0];
      return row ? { conversation: conversation(row), userId: row.userId, messages: (messages!.results as MessageRow[]).map(message).reverse() } : null;
    },
    async countWaiting() {
      return (await database.prepare("SELECT COUNT(*) AS total FROM support_conversation WHERE waitingSince IS NOT NULL").first<{ total: number }>())!.total;
    },
    async startReply({ id, conversationId, text, authorId, at }, keptUntil) {
      const [stored] = await database.batch([
        database.prepare("INSERT INTO support_message (id,conversationId,kind,text,authorId,status,at) VALUES (?,?,'text',?,?,'unconfirmed',?) ON CONFLICT(id) DO NOTHING").bind(id, conversationId, text, authorId, at),
        database.prepare("UPDATE support_conversation SET lastMessageAt=MAX(lastMessageAt,?), expiresAt=MAX(expiresAt,?) WHERE changes()=1 AND id=?").bind(at, keptUntil, conversationId),
      ]);
      return stored!.meta.changes === 1;
    },
    async finishReply(id, outcome) {
      await database.prepare("UPDATE support_message SET whatsappId=COALESCE(?,whatsappId), status=CASE status WHEN 'unconfirmed' THEN ? ELSE status END WHERE id=?")
        .bind(outcome.status === "sent" ? outcome.whatsappId : null, outcome.status, id).run();
    },
    async report({ whatsappId, replyId, status }, replaces, at) {
      const update = await database.prepare(`UPDATE support_message SET status=?, whatsappId=COALESCE(whatsappId,?)
        WHERE status IN (SELECT value FROM json_each(?)) AND (whatsappId=? OR id=?) RETURNING conversationId`)
        .bind(status, whatsappId, JSON.stringify(replaces), whatsappId, replyId ?? null).first<{ conversationId: string }>();
      if (!update || status !== "failed") return undefined;
      const reopened = await database.prepare("UPDATE support_conversation SET waitingSince=? WHERE id=? AND waitingSince IS NULL").bind(at, update.conversationId).run();
      return reopened.meta.changes === 1 ? update.conversationId : undefined;
    },
    async settle(id, seenUntil) {
      await database.prepare("UPDATE support_conversation SET waitingSince=NULL WHERE id=? AND lastIncomingAt<=?").bind(id, seenUntil).run();
    },
    async delete(id) {
      await database.prepare("DELETE FROM support_conversation WHERE id=?").bind(id).run();
    },
  };
}
