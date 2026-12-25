/** What a hybrid query reads; tests supply D1 from Miniflare and fakes for the rest. */
export interface HybridSearchPorts {
  db: D1Database;
  vectors: Pick<VectorizeIndex, "query">;
  /** `instruction` tells the model what the query asks for, in place of its general one. */
  embedQuery(query: string, instruction?: string): Promise<number[]>;
}

export interface HybridSearchChunk {
  key: string;
  title: string;
  text: string;
}

/** Candidates each retriever contributes before fusion, and the most chunks one search returns. */
const candidates = 50;
// Reciprocal rank fusion constant from Cormack et al. (2009).
const rrfK = 60;
const maximumTerms = 12;
// Cosine floor for vector candidates, measured 2026-12-18 on the production index with
// qwen3-embedding-0.6b and queries embedded as `queries` (the model's query instruction):
// gibberish ("xzqwvbnm", "asdfgh") peaks at 0.21–0.22, weak real queries ("pão francês",
// "advogado trabalhista") at 0.33–0.36. Embedding queries as plain `text` shifts every score up.
const minimumSimilarity = 0.27;
/**
 * A search among subcategories alone asks which kind of business solves the visitor's need.
 * Saying so to the model separates what helps from what does not. Measured 2026-12-25 on the
 * production index: "dor de dente", "cachorro doente" and "aula de inglês" score 0.40–0.43 with
 * the right type; "vazamento na pia" and "encanador", which have none, peak at 0.28 and 0.36.
 */
const businessTypeSearch = {
  instruction: "Dado o que uma pessoa precisa resolver, encontre o tipo de negócio que faz isso",
  minimumSimilarity: 0.39,
};
// Title matches outrank body matches; description and text weigh the same.
const bm25Weights = [5, 1, 1];

// Nearly every page has these words, so one of them alone would make any page a match.
const commonWords = new Set([
  "a", "as", "ao", "aos", "à", "às", "com", "da", "das", "de", "do", "dos", "e", "em", "macae", "macaé",
  "na", "nas", "no", "nos", "o", "os", "ou", "para", "por", "um", "uma",
]);

/**
 * An FTS5 query that matches any word of the visitor's text, each as a prefix so "padar" finds
 * "Padaria". Common words count only when the visitor typed nothing else. Words are quoted, so
 * FTS5 operators typed by the visitor stay literal.
 */
export function keywordQuery(query: string) {
  // A decomposed accent is not a letter, so it would split "às" into "a" and "s".
  const words = [...new Set(query.normalize("NFC").toLocaleLowerCase("pt-BR").match(/[\p{L}\p{N}]+/gu) ?? [])];
  const distinctive = words.filter(word => !commonWords.has(word));
  const terms = (distinctive.length ? distinctive : words).slice(0, maximumTerms);
  return terms.length ? terms.map(term => `"${term}"*`).join(" OR ") : undefined;
}

/**
 * Every type is offered in Macaé, so the city says nothing about the need and raises every score:
 * "encanador em macaé" would match any type. A query with only the city keeps it.
 */
export function withoutCity(query: string) {
  return query.normalize("NFC").replace(/(?<![\p{L}\p{N}])(?:(?:em|de|para)\s+)?maca[eé](?![\p{L}\p{N}])/giu, " ").replace(/\s+/gu, " ").trim() || query;
}

/** Fuses ranked id lists by reciprocal rank; ids ranked by both lists rise above ids ranked by one. */
export function fuseRankings(rankings: string[][]) {
  const scores = new Map<string, number>();
  for (const ranking of rankings) {
    ranking.forEach((id, index) => scores.set(id, (scores.get(id) ?? 0) + 1 / (rrfK + index + 1)));
  }
  return [...scores.entries()].sort((left, right) => right[1] - left[1]).map(([id]) => id);
}

function typeClause(types: string[] | undefined) {
  return types ? ` AND d.type IN (${types.map(() => "?").join(", ")})` : "";
}

async function keywordRanking(db: D1Database, query: string, types: string[] | undefined) {
  const match = keywordQuery(query);
  if (!match) return [];
  const { results } = await db.prepare(
    `SELECT d.vector_id FROM search_documents_fts JOIN search_documents d ON d.rowid = search_documents_fts.rowid
     WHERE search_documents_fts MATCH ?${typeClause(types)}
     ORDER BY bm25(search_documents_fts, ${bm25Weights.join(", ")}) LIMIT ${candidates}`,
  ).bind(match, ...(types ?? [])).all<{ vector_id: string }>();
  return results.map(row => row.vector_id);
}

async function vectorRanking(ports: HybridSearchPorts, query: string, types: string[] | undefined) {
  const asksBusinessType = types?.length === 1 && types[0] === "subcategory";
  const embedding = asksBusinessType ? ports.embedQuery(withoutCity(query), businessTypeSearch.instruction) : ports.embedQuery(query);
  const floor = asksBusinessType ? businessTypeSearch.minimumSimilarity : minimumSimilarity;
  const { matches } = await ports.vectors.query(await embedding, {
    topK: candidates, returnValues: false, returnMetadata: "none",
    ...(types ? { filter: { type: { $in: types } } } : {}),
  });
  return matches.filter(match => match.score >= floor).map(match => match.id);
}

/**
 * Ranks the site's own index for one query. Chunks carry the page URL as `key` and the meta
 * description as YAML front matter, the shape `presentSiteSearchChunks` reads.
 */
export async function hybridSearch(ports: HybridSearchPorts, request: { query: string; types?: string[] }, origin: string): Promise<HybridSearchChunk[]> {
  const [keyword, vector] = await Promise.all([
    keywordRanking(ports.db, request.query, request.types),
    vectorRanking(ports, request.query, request.types),
  ]);
  const ranked = fuseRankings([vector, keyword]).slice(0, candidates);
  if (!ranked.length) return [];
  const { results } = await ports.db.prepare(
    `SELECT vector_id, path, title, description, text FROM search_documents WHERE vector_id IN (${ranked.map(() => "?").join(", ")})`,
  ).bind(...ranked).all<{ vector_id: string; path: string; title: string; description: string; text: string }>();
  const rows = new Map(results.map(row => [row.vector_id, row]));
  // A vector whose row a concurrent removal already deleted has no page to present.
  return ranked.flatMap((id) => {
    const row = rows.get(id);
    if (!row) return [];
    const frontMatter = row.description ? `---\ndescription: ${row.description.replace(/\s+/gu, " ")}\n---\n` : "";
    return [{ key: new URL(row.path, origin).href, title: row.title, text: `${frontMatter}${row.text}` }];
  });
}
