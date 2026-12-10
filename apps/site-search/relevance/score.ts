/**
 * Scores a provider against the reference queries in `queries.json`.
 *
 * Input: a JSON array of `{ query, types?, ms, results }`, where `results` are the
 * presented paths in order, as `presentSiteSearchChunks` returns them (at most 5 are read).
 * A query hits when any expected value is a substring of one of its first 5 paths.
 *
 * Usage: node --experimental-strip-types apps/site-search/relevance/score.ts <run.json>
 */
import { readFileSync } from "node:fs";

interface ReferenceQuery {
  query: string;
  kind: string;
  expected: string[];
  types?: string[];
}

interface ProviderRun {
  query: string;
  types?: string[];
  ms: number;
  results: string[];
}

const depth = 5;
const sameTypes = (a?: string[], b?: string[]) => (a ?? []).join() === (b ?? []).join();

export function scoreRuns(queries: ReferenceQuery[], runs: ProviderRun[]) {
  const byKind = new Map<string, { count: number; hits: number; reciprocalRank: number }>();
  const misses: string[] = [];
  for (const reference of queries) {
    const run = runs.find(candidate => candidate.query === reference.query && sameTypes(candidate.types, reference.types));
    if (!run) throw new Error(`No run for "${reference.query}" ${JSON.stringify(reference.types ?? [])}`);
    const rank = run.results.slice(0, depth).findIndex(path => reference.expected.some(value => path.includes(value)));
    const row = byKind.get(reference.kind) ?? { count: 0, hits: 0, reciprocalRank: 0 };
    row.count += 1;
    if (rank >= 0) {
      row.hits += 1;
      row.reciprocalRank += 1 / (rank + 1);
    }
    else misses.push(reference.query + (reference.types ? ` [${reference.types.join(",")}]` : ""));
    byKind.set(reference.kind, row);
  }
  const latencies = runs.map(run => run.ms).sort((a, b) => a - b);
  const percentile = (p: number) => latencies[Math.min(latencies.length - 1, Math.floor(p * latencies.length))];
  return { byKind, misses, p50: percentile(0.5), p95: percentile(0.95) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const queries = JSON.parse(readFileSync(new URL("./queries.json", import.meta.url), "utf8")) as ReferenceQuery[];
  const runs = JSON.parse(readFileSync(process.argv[2] ?? "", "utf8")) as ProviderRun[];
  const { byKind, misses, p50, p95 } = scoreRuns(queries, runs);
  let total = { count: 0, hits: 0, reciprocalRank: 0 };
  console.log("| Tipo | Buscas | Acerto@5 | MRR@5 |\n| --- | --- | --- | --- |");
  for (const [kind, row] of byKind) {
    total = { count: total.count + row.count, hits: total.hits + row.hits, reciprocalRank: total.reciprocalRank + row.reciprocalRank };
    console.log(`| ${kind} | ${row.count} | ${row.hits}/${row.count} | ${(row.reciprocalRank / row.count).toFixed(2)} |`);
  }
  console.log(`| **total** | ${total.count} | ${total.hits}/${total.count} | ${(total.reciprocalRank / total.count).toFixed(2)} |`);
  console.log(`\nLatência p50 ${p50} ms, p95 ${p95} ms.\nErros: ${misses.join("; ") || "nenhum"}`);
}
