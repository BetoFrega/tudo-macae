import { pageChunk, type SearchChunk } from "./searchChunk";

export interface BusinessTypePorts {
  db: D1Database;
  /** Probability of each option, by its key, of being what the person who typed `need` looks for. */
  decide(need: string, options: Record<string, string>): Promise<Record<string, number>>;
}

export const decisionModel = "@cf/cloudflare/clef-flash";
export const decisionInstructions = "O texto é o que uma pessoa de Macaé digitou na busca de negócios. Qual tipo de negócio resolve o que ela precisa?";
/** An answer for what no Subcategory solves, so that the model need not force a match. */
const noType = "none";
/** Above one half, one Subcategory is likelier than all the others and "none" together. */
const minimumProbability = 0.5;

/**
 * The Subcategory whose Businesses solve what the visitor typed, or none. Similarity between
 * texts cannot tell this: "faxineira" and "buquê" resemble "Papelaria e escritório" as much as
 * "dor de dente" resembles "Clínicas odontológicas".
 */
export async function searchBusinessTypes(ports: BusinessTypePorts, need: string, origin: string): Promise<SearchChunk[]> {
  const { results } = await ports.db.prepare(
    "SELECT path, title, description, text FROM search_documents WHERE type = 'subcategory' ORDER BY title, id",
  ).all<{ path: string; title: string; description: string; text: string }>();
  if (!results.length) return [];
  const probabilities = await ports.decide(need, {
    ...Object.fromEntries(results.map((row, index) => [`t${index}`, row.title])),
    [noType]: "Nenhum destes tipos atende",
  });
  return results.filter((_row, index) => (probabilities[`t${index}`] ?? 0) > minimumProbability).map(row => pageChunk(row, origin));
}
