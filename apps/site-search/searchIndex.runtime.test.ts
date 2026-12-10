import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { Miniflare } from "miniflare";
import { readFile } from "node:fs/promises";
import type { SiteSearchDocument } from "@tudomacae/site-search/documents";
import { parseSearchDocuments, removeSearchDocuments, syncSearchDocuments, upsertSearchDocuments, type SearchIndexPorts } from "./searchIndex";

let runtime: Miniflare;
let db: D1Database;
let vectors: Map<string, { values: number[]; metadata: unknown }>;
let embedded: string[];
let failVectors: boolean;

beforeAll(async () => {
  runtime = new Miniflare({ workers: [{ config: {
    name: "site-search-index", compatibilityDate: "2026-09-25", env: { SEARCH_DB: { type: "d1", id: "site-search-index" } },
    manifest: { mainModule: "noop.js", modules: { "noop.js": { type: "esm", contents: "export default { fetch() { return new Response(null); } };" } } },
  } }] });
  await runtime.ready;
  db = await runtime.getD1Database("SEARCH_DB") as unknown as D1Database;
});
afterAll(async () => {
  await runtime?.dispose();
});
beforeEach(async () => {
  await db.exec("DROP TRIGGER IF EXISTS search_documents_after_insert; DROP TRIGGER IF EXISTS search_documents_after_delete; DROP TRIGGER IF EXISTS search_documents_after_update; DROP TABLE IF EXISTS search_documents_fts; DROP TABLE IF EXISTS search_documents;");
  // D1 exec runs one statement per line, so the migration's multi-line statements are joined.
  const migration = await readFile(new URL("migrations/0001_search_documents.sql", import.meta.url), "utf8");
  await db.exec(migration.split("\n").filter(line => !line.startsWith("--")).join(" "));
  vectors = new Map();
  embedded = [];
  failVectors = false;
});

const ports = (): SearchIndexPorts => ({
  db,
  vectors: {
    async upsert(items) {
      if (failVectors) throw new Error("vectorize unavailable");
      for (const item of items) vectors.set(item.id, { values: [...item.values], metadata: item.metadata });
      return { ids: items.map(item => item.id), count: items.length };
    },
    async deleteByIds(ids) {
      for (const id of ids) vectors.delete(id);
      return { ids, count: ids.length };
    },
  } as SearchIndexPorts["vectors"],
  async embedDocuments(texts) {
    embedded.push(...texts);
    return texts.map(text => [text.length, 1]);
  },
  now: () => 1_765_000_000_000,
});

const bakery: SiteSearchDocument = { id: "business:b1", type: "business", path: "/negocio/b1/padaria-clovis", title: "Padaria do Clóvis", description: "Pães e bolos.", text: "Padaria do Clóvis\nPães e bolos." };
const plumber: SiteSearchDocument = { id: "business:b2", type: "business", path: "/negocio/b2/encanador", title: "Encanador Rápido", description: "", text: "Encanador Rápido" };

async function keywordMatches(query: string) {
  const { results } = await db.prepare("SELECT d.id FROM search_documents_fts JOIN search_documents d ON d.rowid = search_documents_fts.rowid WHERE search_documents_fts MATCH ?").bind(query).all<{ id: string }>();
  return results.map(row => row.id);
}

test("a sync stores each page once in D1, its vector and the keyword index, and repeating it embeds nothing", async () => {
  expect(await syncSearchDocuments(ports(), [bakery, plumber])).toEqual({ upserted: 2, unchanged: 0, removed: 0 });
  expect(vectors.size).toBe(2);
  expect([...vectors.values()].map(vector => vector.metadata)).toEqual([{ type: "business" }, { type: "business" }]);
  expect(await keywordMatches("clovis")).toEqual(["business:b1"]);

  embedded = [];
  expect(await syncSearchDocuments(ports(), [bakery, plumber])).toEqual({ upserted: 0, unchanged: 2, removed: 0 });
  expect(embedded).toEqual([]);
});

test("a changed page is embedded again and pages missing from the projection leave both stores", async () => {
  await syncSearchDocuments(ports(), [bakery, plumber]);
  embedded = [];
  const renamed = { ...bakery, title: "Padaria Pão Quente", text: "Padaria Pão Quente" };
  expect(await syncSearchDocuments(ports(), [renamed])).toEqual({ upserted: 1, unchanged: 0, removed: 1 });
  expect(embedded).toEqual(["Padaria Pão Quente\nPães e bolos.\nPadaria Pão Quente"]);
  expect(vectors.size).toBe(1);
  expect(await keywordMatches("clovis")).toEqual([]);
  expect(await keywordMatches("quente")).toEqual(["business:b1"]);
  expect(await keywordMatches("encanador")).toEqual([]);
});

test("event-driven upserts and removals touch only the named pages", async () => {
  await upsertSearchDocuments(ports(), [bakery]);
  expect(await upsertSearchDocuments(ports(), [plumber])).toEqual({ upserted: 1, unchanged: 0, removed: 0 });
  expect(await removeSearchDocuments(ports(), ["business:b1", "business:unknown"])).toEqual({ upserted: 0, unchanged: 0, removed: 1 });
  expect(vectors.size).toBe(1);
  expect(await keywordMatches("encanador")).toEqual(["business:b2"]);
});

test("a failed vector write leaves D1 untouched, so the next sync retries the page", async () => {
  failVectors = true;
  await expect(syncSearchDocuments(ports(), [bakery])).rejects.toThrow("vectorize unavailable");
  expect(await keywordMatches("clovis")).toEqual([]);
  failVectors = false;
  expect(await syncSearchDocuments(ports(), [bakery])).toEqual({ upserted: 1, unchanged: 0, removed: 0 });
});

test("an empty projection is refused instead of emptying the index", async () => {
  await syncSearchDocuments(ports(), [bakery]);
  await expect(syncSearchDocuments(ports(), [])).rejects.toThrow(RangeError);
  expect(vectors.size).toBe(1);
});

test("input that the index cannot store or present is rejected", () => {
  expect(parseSearchDocuments([bakery])).toEqual([bakery]);
  for (const invalid of [null, [null], [{ ...bakery, type: "secret" }], [{ ...bakery, path: "https://x" }], [bakery, bakery], [{ ...bakery, text: 1 }]]) {
    expect(() => parseSearchDocuments(invalid)).toThrow(TypeError);
  }
});
