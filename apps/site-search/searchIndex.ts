import type { SiteSearchDocument } from "@tudomacae/site-search/documents";

/** What the index needs from Cloudflare; tests supply D1 from Miniflare and fakes for the rest. */
export interface SearchIndexPorts {
  db: D1Database;
  vectors: Pick<VectorizeIndex, "upsert" | "deleteByIds">;
  /** One embedding per document text, in order. */
  embedDocuments(texts: string[]): Promise<number[][]>;
  now(): number;
}

export interface SearchIndexChange {
  upserted: number;
  removed: number;
  unchanged: number;
}

const embeddingBatch = 32;
const resultTypes = new Set(["business", "ad", "category", "subcategory", "article", "editorial-section", "topic", "page"]);

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

function isStorable(document: Partial<SiteSearchDocument> | null): document is SiteSearchDocument {
  if (!document) return false;
  const fields = [document.id, document.path, document.title, document.description, document.text];
  return fields.every(field => typeof field === "string") && Boolean(document.id)
    && document.path!.startsWith("/") && !document.path!.startsWith("//") && resultTypes.has(document.type as string);
}

/** Rejects anything a caller could send that the index cannot store or present. */
export function parseSearchDocuments(value: unknown): SiteSearchDocument[] {
  if (!Array.isArray(value)) throw new TypeError("documents must be an array");
  const ids = new Set<string>();
  return value.map((item: unknown) => {
    const document = item as Partial<SiteSearchDocument> | null;
    if (!isStorable(document) || ids.has(document.id)) throw new TypeError("invalid search document");
    ids.add(document.id);
    return { id: document.id, type: document.type, path: document.path, title: document.title, description: document.description, text: document.text };
  });
}

function embeddingText(document: SiteSearchDocument) {
  return [document.title, document.description, document.text].filter(Boolean).join("\n").slice(0, 4000);
}

async function storedHashes(db: D1Database) {
  const { results } = await db.prepare("SELECT id, vector_id, hash FROM search_documents").all<{ id: string; vector_id: string; hash: string }>();
  return new Map(results.map(row => [row.id, row]));
}

async function write(ports: SearchIndexPorts, documents: SiteSearchDocument[], stored: Map<string, { hash: string }>) {
  const pending: Array<SiteSearchDocument & { vectorId: string; hash: string }> = [];
  for (const document of documents) {
    const hash = await sha256(JSON.stringify([document.type, document.path, document.title, document.description, document.text]));
    if (stored.get(document.id)?.hash !== hash) pending.push({ ...document, vectorId: await sha256(document.id), hash });
  }
  for (let start = 0; start < pending.length; start += embeddingBatch) {
    const batch = pending.slice(start, start + embeddingBatch);
    const embeddings = await ports.embedDocuments(batch.map(embeddingText));
    if (embeddings.length !== batch.length) throw new Error("embedding count mismatch");
    await ports.vectors.upsert(batch.map((document, index) => ({
      id: document.vectorId, values: embeddings[index] as number[], metadata: { type: document.type },
    })));
    // D1 is written after Vectorize, so a failed vector write leaves the old hash and the next sync retries it.
    const at = ports.now();
    await ports.db.batch(batch.map(document => ports.db.prepare(
      `INSERT INTO search_documents (id, vector_id, type, path, title, description, text, hash, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET type = excluded.type, path = excluded.path, title = excluded.title,
         description = excluded.description, text = excluded.text, hash = excluded.hash, updated_at = excluded.updated_at`,
    ).bind(document.id, document.vectorId, document.type, document.path, document.title, document.description, document.text, document.hash, at)));
  }
  return { upserted: pending.length, unchanged: documents.length - pending.length };
}

async function remove(ports: SearchIndexPorts, rows: Array<{ id: string; vector_id: string }>) {
  for (let start = 0; start < rows.length; start += 100) {
    const batch = rows.slice(start, start + 100);
    await ports.vectors.deleteByIds(batch.map(row => row.vector_id));
    await ports.db.batch(batch.map(row => ports.db.prepare("DELETE FROM search_documents WHERE id = ?").bind(row.id)));
  }
  return rows.length;
}

/** Writes new or changed documents; unchanged ones cost no embedding. */
export async function upsertSearchDocuments(ports: SearchIndexPorts, documents: SiteSearchDocument[]): Promise<SearchIndexChange> {
  const { upserted, unchanged } = await write(ports, documents, await storedHashes(ports.db));
  return { upserted, unchanged, removed: 0 };
}

export async function removeSearchDocuments(ports: SearchIndexPorts, ids: string[]): Promise<SearchIndexChange> {
  const stored = await storedHashes(ports.db);
  const rows = ids.flatMap((id) => {
    const row = stored.get(id);
    return row ? [row] : [];
  });
  return { upserted: 0, unchanged: 0, removed: await remove(ports, rows) };
}

/** Makes the index hold exactly `documents`: the full projection of public pages. */
export async function syncSearchDocuments(ports: SearchIndexPorts, documents: SiteSearchDocument[]): Promise<SearchIndexChange> {
  // The site always has public pages; an empty projection means a failed read upstream, and
  // applying it would empty the index.
  if (documents.length === 0) throw new RangeError("refusing to sync an empty projection");
  const stored = await storedHashes(ports.db);
  const wanted = new Set(documents.map(document => document.id));
  const { upserted, unchanged } = await write(ports, documents, stored);
  const removed = await remove(ports, [...stored.values()].filter(row => !wanted.has(row.id)));
  return { upserted, unchanged, removed };
}
