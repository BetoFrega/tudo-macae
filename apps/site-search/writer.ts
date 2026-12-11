import { WorkerEntrypoint } from "cloudflare:workers";
import {
  parseSearchDocuments,
  removeSearchDocuments,
  retainSearchDocuments,
  upsertSearchDocuments,
  type SearchIndexChange,
  type SearchIndexPorts,
} from "./searchIndex";
import { embeddingModel, ownIndexBindings } from "./ownIndex";

export function searchIndexPorts(env: Env): SearchIndexPorts {
  const bindings = ownIndexBindings(env);
  if (!bindings) throw new Error("the site search index is not bound");
  return {
    db: bindings.db,
    vectors: bindings.vectors,
    async embedDocuments(texts) {
      const { data } = await bindings.ai.run(embeddingModel, { documents: texts }) as { data: number[][] };
      return data;
    },
    now: () => Date.now(),
  };
}

/**
 * Index changes from Workers bound to this entrypoint. The service binding is the caller's
 * identity, as with `ArticleIndexWriter`; only Workers whose configuration names it reach it.
 */
export class SearchIndexWriter extends WorkerEntrypoint<Env> {
  upsert(documents: unknown, correlationId?: unknown) {
    return this.apply("upsert", correlationId, ports => upsertSearchDocuments(ports, parseSearchDocuments(documents)));
  }

  remove(ids: unknown, correlationId?: unknown) {
    if (!Array.isArray(ids) || !ids.every(id => typeof id === "string")) throw new TypeError("ids must be strings");
    return this.apply("remove", correlationId, ports => removeSearchDocuments(ports, ids));
  }

  /** Removes every page outside `ids`; a rebuild sends the full set of public page ids. */
  retain(ids: unknown, correlationId?: unknown) {
    if (!Array.isArray(ids) || !ids.every(id => typeof id === "string")) throw new TypeError("ids must be strings");
    return this.apply("retain", correlationId, ports => retainSearchDocuments(ports, ids));
  }

  private async apply(operation: string, correlationId: unknown, change: (ports: SearchIndexPorts) => Promise<SearchIndexChange>) {
    const fields = {
      event: "site_search_index", service: "cloudflare-worker", environment: "production",
      release: this.env.WORKER_VERSION?.id ?? "unknown", route: `SearchIndexWriter.${operation}`,
      ...(typeof correlationId === "string" && /^[a-zA-Z0-9_-]{1,128}$/u.test(correlationId) ? { correlationId } : {}),
    };
    try {
      const result = await change(searchIndexPorts(this.env));
      console.log(JSON.stringify({ ...fields, outcome: "success", ...result }));
      return result;
    }
    catch (error) {
      console.error(JSON.stringify({ ...fields, outcome: "failure", errorName: error instanceof Error ? error.name : "unknown" }));
      throw error;
    }
  }
}
