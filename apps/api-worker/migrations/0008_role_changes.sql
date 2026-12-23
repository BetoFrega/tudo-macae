CREATE TABLE role_change (id TEXT PRIMARY KEY, actorId TEXT NOT NULL, targetId TEXT NOT NULL, admin INTEGER, editor INTEGER, createdAt INTEGER NOT NULL, expiresAt INTEGER NOT NULL);
CREATE INDEX role_change_createdAt_idx ON role_change(createdAt DESC, id DESC);
CREATE INDEX role_change_expiresAt_idx ON role_change(expiresAt);
