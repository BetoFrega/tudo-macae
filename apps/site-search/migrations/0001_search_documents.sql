-- One row per public page in the site's own index. `vector_id` names its vector in
-- Vectorize (ids there are limited to 64 bytes); `hash` lets a sync skip unchanged pages.
CREATE TABLE search_documents (
  id TEXT PRIMARY KEY,
  vector_id TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  path TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  text TEXT NOT NULL,
  hash TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Keyword side of the hybrid search. remove_diacritics lets "clovis" match "Clóvis".
CREATE VIRTUAL TABLE search_documents_fts USING fts5(
  title, description, text,
  content = 'search_documents', content_rowid = 'rowid',
  tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TRIGGER search_documents_after_insert AFTER INSERT ON search_documents BEGIN
  INSERT INTO search_documents_fts(rowid, title, description, text) VALUES (new.rowid, new.title, new.description, new.text);
END;
CREATE TRIGGER search_documents_after_delete AFTER DELETE ON search_documents BEGIN
  INSERT INTO search_documents_fts(search_documents_fts, rowid, title, description, text) VALUES ('delete', old.rowid, old.title, old.description, old.text);
END;
CREATE TRIGGER search_documents_after_update AFTER UPDATE ON search_documents BEGIN
  INSERT INTO search_documents_fts(search_documents_fts, rowid, title, description, text) VALUES ('delete', old.rowid, old.title, old.description, old.text);
  INSERT INTO search_documents_fts(rowid, title, description, text) VALUES (new.rowid, new.title, new.description, new.text);
END;
