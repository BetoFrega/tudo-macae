import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { Miniflare } from "miniflare";
import { readFile } from "node:fs/promises";
import type { SiteSearchDocument } from "@tudomacae/site-search/documents";
import { fuseRankings, hybridSearch, keywordQuery, withoutCity } from "./hybridSearch";
import { parseSearchDocuments, removeSearchDocuments, retainSearchDocuments, upsertSearchDocuments, type SearchIndexPorts } from "./searchIndex";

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

test("an upsert stores each page once in D1, its vector and the keyword index, and repeating it embeds nothing", async () => {
  expect(await upsertSearchDocuments(ports(), [bakery, plumber])).toEqual({ upserted: 2, unchanged: 0, removed: 0 });
  expect(vectors.size).toBe(2);
  expect([...vectors.values()].map(vector => vector.metadata)).toEqual([{ type: "business" }, { type: "business" }]);
  expect(await keywordMatches("clovis")).toEqual(["business:b1"]);

  embedded = [];
  expect(await upsertSearchDocuments(ports(), [bakery, plumber])).toEqual({ upserted: 0, unchanged: 2, removed: 0 });
  expect(embedded).toEqual([]);
});

test("a changed page is embedded again and replaces its old words", async () => {
  await upsertSearchDocuments(ports(), [bakery]);
  embedded = [];
  const renamed = { ...bakery, title: "Padaria Pão Quente", text: "Padaria Pão Quente" };
  expect(await upsertSearchDocuments(ports(), [renamed])).toEqual({ upserted: 1, unchanged: 0, removed: 0 });
  expect(embedded).toEqual(["Padaria Pão Quente\nPães e bolos.\nPadaria Pão Quente"]);
  expect(vectors.size).toBe(1);
  expect(await keywordMatches("clovis")).toEqual([]);
  expect(await keywordMatches("quente")).toEqual(["business:b1"]);
});

test("removals touch only the named pages", async () => {
  await upsertSearchDocuments(ports(), [bakery, plumber]);
  expect(await removeSearchDocuments(ports(), ["business:b1", "business:unknown"])).toEqual({ upserted: 0, unchanged: 0, removed: 1 });
  expect(vectors.size).toBe(1);
  expect(await keywordMatches("encanador")).toEqual(["business:b2"]);
});

test("a rebuild keeps only the public pages it names and refuses an empty set", async () => {
  await upsertSearchDocuments(ports(), [bakery, plumber]);
  expect(await retainSearchDocuments(ports(), ["business:b2"])).toEqual({ upserted: 0, unchanged: 0, removed: 1 });
  expect(await keywordMatches("clovis")).toEqual([]);
  await expect(retainSearchDocuments(ports(), [])).rejects.toThrow(RangeError);
  expect(vectors.size).toBe(1);
});

test("a failed vector write leaves D1 untouched, so a retry writes the page", async () => {
  failVectors = true;
  await expect(upsertSearchDocuments(ports(), [bakery])).rejects.toThrow("vectorize unavailable");
  expect(await keywordMatches("clovis")).toEqual([]);
  failVectors = false;
  expect(await upsertSearchDocuments(ports(), [bakery])).toEqual({ upserted: 1, unchanged: 0, removed: 0 });
});

test("input that the index cannot store or present is rejected", () => {
  expect(parseSearchDocuments([bakery])).toEqual([bakery]);
  for (const invalid of [null, [null], [{ ...bakery, type: "secret" }], [{ ...bakery, path: "https://x" }], [{ ...bakery, path: "//evil.test/x" }], [bakery, bakery], [{ ...bakery, text: 1 }]]) {
    expect(() => parseSearchDocuments(invalid)).toThrow(TypeError);
  }
});

const category: SiteSearchDocument = { id: "category:food", type: "category", path: "/categoria/food/alimentacao", title: "Alimentação", description: "Alimentação em Macaé.", text: "Alimentação\nPadarias" };

function searchPorts(vectorRanking: string[], queried: Array<{ filter?: unknown }> = []) {
  return {
    db,
    vectors: { async query(_vector: number[], options: { filter?: unknown }) {
      queried.push({ filter: options.filter });
      return { count: vectorRanking.length, matches: vectorRanking.map((id, index) => ({ id, score: 1 - index / 10 })) };
    } } as unknown as Pick<VectorizeIndex, "query">,
    embedQuery: async () => [1, 0],
  };
}

async function vectorId(documentId: string) {
  return (await db.prepare("SELECT vector_id FROM search_documents WHERE id = ?").bind(documentId).first<{ vector_id: string }>())!.vector_id;
}

test("keyword queries match any distinctive word as a prefix and keep FTS5 syntax literal", () => {
  expect(keywordQuery("Padar  Clóvis padar")).toBe("\"padar\"* OR \"clóvis\"*");
  expect(keywordQuery("NEAR(\"x\" OR) -*")).toBe("\"near\"* OR \"x\"* OR \"or\"*");
  expect(keywordQuery("?!")).toBeUndefined();
  // Common words count only when the visitor typed nothing else, however the accents are encoded.
  for (const form of ["NFC", "NFD"]) {
    expect(keywordQuery("Farmácia às 22 em Macaé".normalize(form))).toBe("\"farmácia\"* OR \"22\"*");
    expect(keywordQuery("Às".normalize(form))).toBe("\"às\"*");
  }
});

test("reciprocal rank fusion lifts pages both retrievers rank and breaks ties by the first ranking", () => {
  expect(fuseRankings([["a", "b", "c"], ["c", "d"]])).toEqual(["c", "a", "b", "d"]);
});

test("a hybrid search fuses keyword and vector ranks and answers chunks the presentation reads", async () => {
  await upsertSearchDocuments(ports(), [bakery, plumber, category]);
  const chunks = await hybridSearch(searchPorts([await vectorId("business:b2"), await vectorId("category:food")]), { query: "clovis" }, "https://www.tudomacae.com.br");
  expect(chunks.map(chunk => chunk.key)).toEqual([
    "https://www.tudomacae.com.br/negocio/b2/encanador",
    "https://www.tudomacae.com.br/negocio/b1/padaria-clovis",
    "https://www.tudomacae.com.br/categoria/food/alimentacao",
  ]);
  expect(chunks[1]).toEqual({ key: "https://www.tudomacae.com.br/negocio/b1/padaria-clovis", title: "Padaria do Clóvis",
    text: "---\ndescription: Pães e bolos.\n---\nPadaria do Clóvis\nPães e bolos." });
  expect(chunks[0]!.text).toBe("Encanador Rápido");
});

test("a typed search filters both retrievers by result type", async () => {
  await upsertSearchDocuments(ports(), [bakery, plumber, category]);
  const queried: Array<{ filter?: unknown }> = [];
  const chunks = await hybridSearch(searchPorts([], queried), { query: "padarias alimentacao", types: ["category"] }, "https://www.tudomacae.com.br");
  expect(chunks.map(chunk => chunk.key)).toEqual(["https://www.tudomacae.com.br/categoria/food/alimentacao"]);
  expect(queried).toEqual([{ filter: { type: { $in: ["category"] } } }]);
});

test("a vector whose page was removed meanwhile is skipped", async () => {
  await upsertSearchDocuments(ports(), [bakery]);
  expect(await hybridSearch(searchPorts(["removed-vector"]), { query: "?" }, "https://www.tudomacae.com.br")).toEqual([]);
});

test("vector neighbours below the similarity floor are not results, so an unrelated query finds nothing", async () => {
  await upsertSearchDocuments(ports(), [bakery, plumber]);
  const [near, far] = [await vectorId("business:b1"), await vectorId("business:b2")];
  const scored = (matches: Array<{ id: string; score: number }>) => ({
    ...searchPorts([]), vectors: { query: async () => ({ count: matches.length, matches }) } as unknown as Pick<VectorizeIndex, "query">,
  });
  const keys = async (matches: Array<{ id: string; score: number }>) =>
    (await hybridSearch(scored(matches), { query: "xzqwvbnm" }, "https://www.tudomacae.com.br")).map(chunk => chunk.key);
  expect(await keys([{ id: near, score: 0.27 }, { id: far, score: 0.26 }])).toEqual(["https://www.tudomacae.com.br/negocio/b1/padaria-clovis"]);
  expect(await keys([{ id: far, score: 0.22 }])).toEqual([]);
});

test("a search among subcategories alone asks for the kind of business, without the city, and needs a closer match", async () => {
  const dentists: SiteSearchDocument = { id: "subcategory:dentists", type: "subcategory", path: "/categoria/health/saude/dentists/dentistas", title: "Dentistas", description: "Dentistas em Macaé.", text: "Dentistas\nSaúde" };
  await upsertSearchDocuments(ports(), [dentists]);
  const id = await vectorId(dentists.id);
  const embedQuery = vi.fn(async () => [1, 0]);
  const found = async (score: number, query: string, types: string[]) => (await hybridSearch(
    { db, embedQuery, vectors: { query: async () => ({ count: 1, matches: [{ id, score }] }) } as unknown as Pick<VectorizeIndex, "query"> },
    { query, types }, "https://www.tudomacae.com.br",
  )).length;

  expect(await found(0.39, "dor de dente em Macaé", ["subcategory"])).toBe(1);
  expect(await found(0.38, "vazamento na pia", ["subcategory"])).toBe(0);
  expect(await found(0.38, "vazamento em Macaé", ["category", "subcategory"])).toBe(1);
  expect(embedQuery.mock.calls).toEqual([
    ["dor de dente", expect.stringContaining("tipo de negócio")], ["vazamento na pia", expect.stringContaining("tipo de negócio")], ["vazamento em Macaé"],
  ]);
});

test.each([["encanador em macaé", "encanador"], ["Macaé: dentista", ": dentista"], ["mudança para Macae?", "mudança ?"], ["dentista macaense", "dentista macaense"], ["em Macaé", "em Macaé"]])("the need in %j is %j", (query, need) => {
  for (const form of ["NFC", "NFD"]) expect(withoutCity(query.normalize(form)).normalize("NFC")).toBe(need);
});
