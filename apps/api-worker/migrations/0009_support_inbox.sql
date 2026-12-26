CREATE TABLE support_conversation (id TEXT PRIMARY KEY, number TEXT, userId TEXT, name TEXT, lastIncomingAt INTEGER NOT NULL, lastMessageAt INTEGER NOT NULL, waitingSince INTEGER, expiresAt INTEGER NOT NULL);
CREATE INDEX support_conversation_number_idx ON support_conversation(number);
CREATE INDEX support_conversation_userId_idx ON support_conversation(userId);
CREATE INDEX support_conversation_waitingSince_idx ON support_conversation(waitingSince);
CREATE INDEX support_conversation_lastMessageAt_idx ON support_conversation(lastMessageAt DESC);
CREATE INDEX support_conversation_expiresAt_idx ON support_conversation(expiresAt);
CREATE TABLE support_message (position INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, conversationId TEXT NOT NULL REFERENCES support_conversation(id) ON DELETE CASCADE, whatsappId TEXT UNIQUE, kind TEXT NOT NULL, text TEXT NOT NULL, authorId TEXT, status TEXT CHECK (status IN ('unconfirmed','sent','delivered','failed')), at INTEGER NOT NULL, seenUntil INTEGER, CHECK ((authorId IS NULL)=(status IS NULL)));
CREATE INDEX support_message_conversationId_idx ON support_message(conversationId, at, position);
