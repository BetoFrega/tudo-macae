import type { CategoryWithSubcategories } from "@tudomacae/categories/categoryCatalog";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import { siteSearchProjection, type SearchableAd, type SearchableBusiness, type SiteSearchDocument } from "@tudomacae/site-search/documents";
import { createClassifiedsCapabilities } from "./classifiedsCapabilities";
import { createClassifiedsAdStores } from "./db/classifiedsAds";
import type { WorkerDependencies } from "./workerDependencies";

/** The `SearchIndexWriter` entrypoint of the site search Worker, as the hourly sync uses it. */
export interface SiteSearchIndexWriter {
  sync(documents: SiteSearchDocument[], correlationId?: string): Promise<{ upserted: number; removed: number; unchanged: number }>;
}

const adPageSize = 30;

async function readPublicAds(persistence: ClassifiedsPersistence) {
  const stores = createClassifiedsAdStores({ persistence, actorId: "", admin: false, emailVerified: false, now: Date.now, newId: () => crypto.randomUUID() });
  const ads: SearchableAd[] = [];
  let after: { id: string; createdAt: number } | undefined;
  for (;;) {
    const page = await stores.publicPage({ scope: { kind: "all" }, limit: adPageSize, ...(after ? { after } : {}) });
    ads.push(...page.items);
    if (!page.hasMore || !page.lastScanned) return ads;
    after = page.lastScanned;
  }
}

/** Every page the site search presents, read anonymously from the Classifieds D1 so only public data enters. */
export async function readSiteSearchProjection(persistence: ClassifiedsPersistence, correlationId: string) {
  const reader = createClassifiedsCapabilities({ persistence, correlationId });
  const [categories, businesses, ads] = await Promise.all([
    reader.read("categories.catalog", null) as Promise<CategoryWithSubcategories[]>,
    reader.read("business.sitemap", null) as Promise<SearchableBusiness[]>,
    readPublicAds(persistence),
  ]);
  return siteSearchProjection({ taxonomy: { categories }, businesses, ads });
}

function syncEvent(env: Env) {
  return { event: "site_search_index_sync", service: "api-worker", environment: env.WORKERS_ENVIRONMENT ?? "unknown", release: env.CF_VERSION_METADATA?.id ?? "unknown" };
}

/** Converges the site search index on the Classifieds D1; unchanged pages cost no embedding. */
export async function runSiteSearchIndexSync(dependencies: WorkerDependencies, env: Env) {
  const persistence = dependencies.classifiedsPersistence?.(env);
  const index = dependencies.siteSearchIndex?.(env);
  // Only production binds the index; other deployments have no site search to keep current.
  if (!persistence || !index) return;
  const correlationId = crypto.randomUUID();
  const base = { ...syncEvent(env), correlationId };
  try {
    const documents = await readSiteSearchProjection(persistence, correlationId);
    const change = await index.sync(documents, correlationId);
    // Counts only: page titles and texts stay out of logs. One line per hour also shows the run is alive.
    console.info(JSON.stringify({ ...base, outcome: change.upserted || change.removed ? "synchronized" : "unchanged", documents: documents.length, ...change }));
  }
  catch (error) {
    console.error(JSON.stringify({ ...base, outcome: "failed", errorName: error instanceof Error ? error.name : "unknown" }));
    throw error;
  }
}
