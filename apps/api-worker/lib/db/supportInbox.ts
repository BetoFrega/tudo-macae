import type { SupportInboxStore, SupportMessage, SupportMessageKind, SupportReplyStatus } from "@tudomacae/support-inbox";

type ConversationRow = { id: string; number: string | null; userId: string | null; name: string | null; lastIncomingAt: number; lastMessageAt: number; waitingSince: number | null };
/** Received messages have no status, and `position` numbers them in arrival order. */
const unseenSince = (conversationId: string, seenUntil: string) => `EXISTS (SELECT 1 FROM support_message WHERE conversationId=${conversationId} AND status IS NULL AND position>${seenUntil})`;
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
  return {
    async receive({ whatsappId, contact, name, kind, text, at }, keptUntil) {
      const [userId, number] = [contact.userId ?? null, contact.number ?? null];
      const [before, , stored, , owner] = await database.batch<{ waitingSince: number | null; id: string }>([
        database.prepare(`SELECT waitingSince FROM support_conversation WHERE id=${contactConversation}`).bind(userId, number),
        database.prepare(`INSERT INTO support_conversation (id,userId,number,lastIncomingAt,lastMessageAt,expiresAt) SELECT ?3,?1,?2,?4,?4,?5
          WHERE NOT EXISTS (SELECT 1 FROM support_conversation WHERE ${sameContact}) AND NOT EXISTS (SELECT 1 FROM support_message WHERE whatsappId=?6)`).bind(userId, number, newId(), at, keptUntil, whatsappId),
        database.prepare(`INSERT INTO support_message (id,conversationId,whatsappId,kind,text,at) SELECT ?3,${contactConversation},?4,?5,?6,?7
          WHERE NOT EXISTS (SELECT 1 FROM support_message WHERE whatsappId=?4)`).bind(userId, number, newId(), whatsappId, kind, text, at),
        // changes() still counts the message's INSERT here, so a redelivered message moves nothing.
        // A delayed message never brings back an older address or name: a reply would reach whoever holds the old number.
        database.prepare(`UPDATE support_conversation SET userId=COALESCE(userId,?1), number=CASE WHEN ?4>=lastIncomingAt THEN COALESCE(?2,number) ELSE COALESCE(number,?2) END,
          name=CASE WHEN ?4>=lastIncomingAt THEN COALESCE(?3,name) ELSE COALESCE(name,?3) END, lastIncomingAt=MAX(lastIncomingAt,?4),
          lastMessageAt=MAX(lastMessageAt,?4), waitingSince=COALESCE(waitingSince,?4), expiresAt=MAX(expiresAt,?5) WHERE changes()=1 AND id=${contactConversation}`).bind(userId, number, name ?? null, at, keptUntil),
        database.prepare("SELECT conversationId AS id FROM support_message WHERE whatsappId=?").bind(whatsappId),
      ]);
      if (stored!.meta.changes !== 1 || typeof before!.results[0]?.waitingSince === "number") return undefined;
      return owner!.results[0]!.id;
    },
    async list(limit) {
      const { results } = await database.prepare(`SELECT c.*, m.id AS messageId, m.kind, m.text, m.status, m.authorId, m.at
        FROM (SELECT * FROM support_conversation ORDER BY waitingSince IS NULL, waitingSince, lastMessageAt DESC, id LIMIT ?) c
        JOIN support_message m ON m.position=(SELECT position FROM support_message WHERE conversationId=c.id ORDER BY at DESC, position DESC LIMIT 1)
        ORDER BY c.waitingSince IS NULL, c.waitingSince, c.lastMessageAt DESC, c.id`).bind(limit).all<ConversationRow & Omit<MessageRow, "id"> & { messageId: string }>();
      return results.map(({ messageId, ...row }) => {
        const { lastIncomingAt: _, ...summary } = conversation(row);
        return { ...summary, last: message({ ...row, id: messageId } as MessageRow) };
      });
    },
    async read(id, limit) {
      const [found, messages] = await database.batch([
        database.prepare("SELECT *, (SELECT MAX(position) FROM support_message WHERE conversationId=?1 AND status IS NULL) AS seenUntil FROM support_conversation WHERE id=?1").bind(id),
        database.prepare("SELECT id,kind,text,status,authorId,at FROM support_message WHERE conversationId=? ORDER BY at DESC, position DESC LIMIT ?").bind(id, limit),
      ]);
      const row = (found!.results as Array<ConversationRow & { seenUntil: number }>)[0];
      return row ? { conversation: { ...conversation(row), seenUntil: row.seenUntil }, userId: row.userId, messages: (messages!.results as MessageRow[]).map(message).reverse() } : null;
    },
    async countWaiting() {
      return (await database.prepare("SELECT COUNT(*) AS total FROM support_conversation WHERE waitingSince IS NOT NULL").first<{ total: number }>())!.total;
    },
    async startReply({ id, conversationId, text, authorId, at, seenUntil }, keptUntil) {
      const [stored] = await database.batch([
        database.prepare("INSERT INTO support_message (id,conversationId,kind,text,authorId,status,at,seenUntil) VALUES (?,?,'text',?,?,'unconfirmed',?,?) ON CONFLICT(id) DO NOTHING").bind(id, conversationId, text, authorId, at, seenUntil),
        database.prepare("UPDATE support_conversation SET lastMessageAt=MAX(lastMessageAt,?), expiresAt=MAX(expiresAt,?) WHERE changes()=1 AND id=?").bind(at, keptUntil, conversationId),
      ]);
      return stored!.meta.changes === 1;
    },
    async finishReply(id, outcome) {
      await database.batch([
        database.prepare("UPDATE support_message SET whatsappId=COALESCE(?,whatsappId), status=CASE status WHEN 'unconfirmed' THEN ? ELSE status END WHERE id=?")
          .bind(outcome.status === "sent" ? outcome.whatsappId : null, outcome.status, id),
        database.prepare(`UPDATE support_conversation SET waitingSince=NULL WHERE id=(SELECT conversationId FROM support_message WHERE id=?1 AND status IN ('sent','delivered'))
          AND NOT ${unseenSince("support_conversation.id", "(SELECT seenUntil FROM support_message WHERE id=?1)")}`).bind(id),
      ]);
    },
    async report({ whatsappId, replyId, status }, replaces, at) {
      const [, , reopened] = await database.batch<{ id: string }>([
        // Before the report is applied: only the first confirmation of a send ends the wait.
        database.prepare(`UPDATE support_conversation SET waitingSince=NULL WHERE ?1 IN ('sent','delivered') AND EXISTS (SELECT 1 FROM support_message m
          WHERE (m.whatsappId=?2 OR m.id=?3) AND m.status='unconfirmed' AND m.conversationId=support_conversation.id AND NOT ${unseenSince("m.conversationId", "m.seenUntil")})`).bind(status, whatsappId, replyId ?? null),
        database.prepare(`UPDATE support_message SET status=?, whatsappId=COALESCE(whatsappId,?)
          WHERE status IN (SELECT value FROM json_each(?)) AND (whatsappId=? OR id=?)`).bind(status, whatsappId, JSON.stringify(replaces), whatsappId, replyId ?? null),
        // changes() still counts the report's UPDATE here, so a repeated report reopens nothing.
        database.prepare(`UPDATE support_conversation SET waitingSince=? WHERE changes()=1 AND ?='failed' AND waitingSince IS NULL
          AND id=(SELECT conversationId FROM support_message WHERE whatsappId=? OR id=?) RETURNING id`).bind(at, status, whatsappId, replyId ?? null),
      ]);
      return reopened!.results[0]?.id;
    },
    async settle(id, seenUntil) {
      await database.prepare(`UPDATE support_conversation SET waitingSince=NULL WHERE id=?1 AND NOT ${unseenSince("?1", "?2")}`).bind(id, seenUntil).run();
    },
    async delete(id) {
      await database.prepare("DELETE FROM support_conversation WHERE id=?").bind(id).run();
    },
  };
}
