export const embeddingModel = "@cf/qwen/qwen3-embedding-0.6b";

/** The own-index bindings, or undefined where the deployment does not bind them. */
export function ownIndexBindings(env: Env) {
  const { SEARCH_DB: db, SEARCH_VECTORS: vectors, AI: ai } = env;
  return db && vectors && ai ? { db, vectors, ai } : undefined;
}
