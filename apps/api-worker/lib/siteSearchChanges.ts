import type { AdData } from "@tudomacae/ads/types";
import type { BusinessPublicData } from "@tudomacae/advertiser-identity/business";
import type { CatalogFlagDecision } from "@tudomacae/advertiser-identity/offeringCatalog";
import type { CategoryWithSubcategories } from "@tudomacae/categories/categoryCatalog";
import type { ClassifiedsWriteOperation } from "@tudomacae/classifieds-client/protocol";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import { adSearchDocument, businessSearchDocument, siteSearchProjection, type SearchTaxonomy, type SiteSearchDocument } from "@tudomacae/site-search/documents";
import { z } from "zod";
import { removedTargets } from "./classifiedsCanonical";
import { createClassifiedsCapabilities } from "./classifiedsCapabilities";
import { createClassifiedsAdStores } from "./db/classifiedsAds";

/** One public entity whose search page must match its current state, or a full rebuild. */
export type SiteSearchChange = { kind: "business" | "ad"; id: string } | { kind: "all" };
export const siteSearchChange = z.union([
  z.strictObject({ kind: z.enum(["business", "ad"]), id: z.string().min(1).max(256) }),
  z.strictObject({ kind: z.literal("all") }),
]);

type IndexChange = { upserted: number; removed: number; unchanged: number };
/** The `SearchIndexWriter` entrypoint of the site search Worker. */
export interface SiteSearchIndexWriter {
  upsert(documents: SiteSearchDocument[], correlationId?: string): Promise<IndexChange>;
  remove(ids: string[], correlationId?: string): Promise<IndexChange>;
  retain(ids: string[], correlationId?: string): Promise<IndexChange>;
}
export type SiteSearchChangeQueue = Pick<Queue<SiteSearchChange>, "sendBatch">;

type Capabilities = ReturnType<typeof createClassifiedsCapabilities>;

const businessOperations = new Set<ClassifiedsWriteOperation>([
  "profiles.create", "profiles.update", "profiles.classify", "profiles.admin.create", "profiles.admin.update", "profiles.admin.delete",
  "offerings.save", "offerings.visibility", "offerings.enablement",
]);
const adOperations = new Set<ClassifiedsWriteOperation>([
  "ads.create", "ads.update", "ads.status", "ads.delete", "publications.publish", "publications.delete", "publications.photos",
]);
// Renaming or retiring a Category changes every page labelled with it.
const taxonomyOperations = new Set<ClassifiedsWriteOperation>([
  "categories.create", "categories.update", "categories.delete", "categories.seed",
  "subcategories.create", "subcategories.update", "subcategories.delete",
]);
const queueBatch = 100;

/** Ids a write names: in its input, or in its result when the write creates the entity. */
function namedIds(input: unknown, result: unknown) {
  const fields = (value: unknown) => (value && typeof value === "object" ? value as Record<string, unknown> : {});
  const candidates = [fields(input).id, fields(input).businessId, fields(input).profileId,
    result, fields(result).id, fields(result).profileId, fields(result).adId, fields(result).businessId];
  return [...new Set(candidates.flatMap(value => (typeof value === "string" && value.trim() ? [value.trim()] : [])))];
}

/** The search pages a committed write may have changed; reading each one's current state decides what happens to it. */
export function searchChangesOf(operation: ClassifiedsWriteOperation, input: unknown, result: unknown, removed: Array<{ kind: string; id?: string }> = []): SiteSearchChange[] {
  if (taxonomyOperations.has(operation)) return [{ kind: "all" }];
  const kind = businessOperations.has(operation) ? "business" : adOperations.has(operation) ? "ad" : undefined;
  const named: SiteSearchChange[] = kind ? namedIds(input, result).map(id => ({ kind, id })) : [];
  const gone = removed.flatMap(target => (target.id && (target.kind === "profile" || target.kind === "ad")
    ? [{ kind: target.kind === "profile" ? "business" as const : "ad" as const, id: target.id }]
    : []));
  return [...new Map([...named, ...gone].map(change => [JSON.stringify(change), change])).values()];
}

function sendChanges(queue: SiteSearchChangeQueue, changes: SiteSearchChange[]) {
  const sends: Array<Promise<unknown>> = [];
  for (let start = 0; start < changes.length; start += queueBatch) sends.push(queue.sendBatch(changes.slice(start, start + queueBatch).map(body => ({ body }))));
  return Promise.all(sends);
}

/**
 * Queues each committed write's search changes. The write has already committed when the send runs,
 * so a failed send is reported, never surfaced to the writer; the page stays stale until it changes again.
 */
export function publishingSearchChanges(capabilities: Capabilities, queue: SiteSearchChangeQueue | undefined, reportFailed: (operation: ClassifiedsWriteOperation, count: number, error: unknown) => void): Capabilities {
  if (!queue) return capabilities;
  return {
    ...capabilities,
    async write(operation, input) {
      // Identity deletion removes the Ads too, so they are read before the write.
      const removed = operation === "profiles.identity.delete" ? await removedTargets(capabilities, operation, input) : [];
      const result = await capabilities.write(operation, input);
      const changes = searchChangesOf(operation, input, result, removed);
      if (changes.length) await sendChanges(queue, changes).catch((error: unknown) => reportFailed(operation, changes.length, error));
      return result;
    },
  };
}

type IndexingDependencies = {
  persistence: ClassifiedsPersistence; index: SiteSearchIndexWriter; queue: SiteSearchChangeQueue;
  offeringFlag?: (id: string) => Promise<CatalogFlagDecision>; correlationId: string;
};

async function readOrNull<T>(read: () => Promise<unknown>) {
  try {
    return await read() as T | null;
  }
  catch (error) {
    // An id no public read accepts names no public page.
    if (error instanceof z.ZodError) return null;
    throw error;
  }
}

async function businessDocument(reader: Capabilities, taxonomy: SearchTaxonomy, id: string) {
  const business = await readOrNull<BusinessPublicData>(() => reader.read("business.read", { id }));
  if (!business) return undefined;
  const offerings = await readOrNull<{ items: Array<{ name: string; description: string }> }>(() => reader.read("offerings.public", { businessId: id }));
  return businessSearchDocument({ ...business, ...(offerings ? { offerings: offerings.items } : {}) }, taxonomy);
}

async function adDocument(reader: Capabilities, taxonomy: SearchTaxonomy, id: string) {
  const ad = await readOrNull<AdData>(() => reader.read("ads.read", { id }));
  return ad?.status === "active" ? adSearchDocument(ad, taxonomy) : undefined;
}

async function publicAdIds(persistence: ClassifiedsPersistence) {
  const stores = createClassifiedsAdStores({ persistence, actorId: "", admin: false, emailVerified: false, now: Date.now, newId: () => crypto.randomUUID() });
  const ids: string[] = [];
  let after: { id: string; createdAt: number } | undefined;
  for (;;) {
    const page = await stores.publicPage({ scope: { kind: "all" }, limit: 30, ...(after ? { after } : {}) });
    ids.push(...page.items.map(ad => ad.id));
    if (!page.hasMore || !page.lastScanned) return ids;
    after = page.lastScanned;
  }
}

/**
 * Indexes the pages without an entity of their own, queues one change per public Business and Ad,
 * and drops every page no longer public.
 */
async function rebuild(dependencies: IndexingDependencies, reader: Capabilities, taxonomy: SearchTaxonomy) {
  const pages = siteSearchProjection({ taxonomy, businesses: [], ads: [] });
  const businesses = (await reader.read("business.sitemap", null) as Array<{ id: string }>).map(business => business.id);
  const ads = await publicAdIds(dependencies.persistence);
  await dependencies.index.upsert(pages, dependencies.correlationId);
  await sendChanges(dependencies.queue, [...businesses.map(id => ({ kind: "business" as const, id })), ...ads.map(id => ({ kind: "ad" as const, id }))]);
  const retained = await dependencies.index.retain([...pages.map(page => page.id), ...businesses.map(id => `business:${id}`), ...ads.map(id => `ad:${id}`)], dependencies.correlationId);
  return { documents: pages.length, queued: businesses.length + ads.length, removed: retained.removed };
}

/** Brings each changed page to its entity's current public state; a page whose entity is no longer public leaves the index. */
export async function applySiteSearchChanges(changes: SiteSearchChange[], dependencies: IndexingDependencies) {
  const reader = createClassifiedsCapabilities({ persistence: dependencies.persistence, correlationId: dependencies.correlationId,
    ...(dependencies.offeringFlag ? { offeringFlag: dependencies.offeringFlag } : {}) });
  const taxonomy = { categories: await reader.read("categories.catalog", null) as CategoryWithSubcategories[] };
  if (changes.some(change => change.kind === "all")) return { rebuilt: true, ...await rebuild(dependencies, reader, taxonomy) };
  const documents: SiteSearchDocument[] = [];
  const removals: string[] = [];
  const unique = [...new Map(changes.map(change => [JSON.stringify(change), change as SiteSearchChange & { id: string }])).values()];
  for (const change of unique) {
    const document = change.kind === "business" ? await businessDocument(reader, taxonomy, change.id) : await adDocument(reader, taxonomy, change.id);
    if (document) documents.push(document);
    else removals.push(`${change.kind}:${change.id}`);
  }
  const upserted = documents.length ? await dependencies.index.upsert(documents, dependencies.correlationId) : { upserted: 0, unchanged: 0, removed: 0 };
  const removed = removals.length ? await dependencies.index.remove(removals, dependencies.correlationId) : { upserted: 0, unchanged: 0, removed: 0 };
  return { rebuilt: false, upserted: upserted.upserted, unchanged: upserted.unchanged, removed: removed.removed };
}

type ConsumerDependencies = {
  classifiedsPersistence?: (env: Env) => ClassifiedsPersistence;
  siteSearchIndex?: (env: Env) => SiteSearchIndexWriter | undefined;
  siteSearchChanges?: (env: Env) => SiteSearchChangeQueue | undefined;
  classifiedsOfferingFlag?: (env: Env) => (id: string) => Promise<CatalogFlagDecision>;
};

function changeEvent(env: Env) {
  return { event: "site_search_change", service: "api-worker", environment: env.WORKERS_ENVIRONMENT ?? "unknown", release: env.CF_VERSION_METADATA?.id ?? "unknown", correlationId: crypto.randomUUID() };
}

/** A malformed body is acknowledged and logged, since retrying cannot fix it. */
function validChanges(batch: MessageBatch<unknown>, event: ReturnType<typeof changeEvent>) {
  return batch.messages.flatMap((message) => {
    const parsed = siteSearchChange.safeParse(message.body);
    if (parsed.success) return [parsed.data];
    message.ack();
    console.error(JSON.stringify({ ...event, outcome: "malformed", attempts: message.attempts }));
    return [];
  });
}

function indexingDependencies(env: Env, dependencies: ConsumerDependencies, correlationId: string): IndexingDependencies {
  const persistence = dependencies.classifiedsPersistence?.(env);
  const index = dependencies.siteSearchIndex?.(env);
  const queue = dependencies.siteSearchChanges?.(env);
  if (!persistence || !index || !queue) throw new Error("Site search bindings are missing");
  const offeringFlag = dependencies.classifiedsOfferingFlag?.(env);
  return { persistence, index, queue, correlationId, ...(offeringFlag ? { offeringFlag } : {}) };
}

/** Consumes one queue batch; a failure throws, so the Queue retries the unacknowledged messages and finally dead-letters them. */
export async function consumeSiteSearchChanges(batch: MessageBatch<unknown>, env: Env, dependencies: ConsumerDependencies) {
  const event = changeEvent(env);
  const changes = validChanges(batch, event);
  if (!changes.length) return;
  try {
    const outcome = await applySiteSearchChanges(changes, indexingDependencies(env, dependencies, event.correlationId));
    // Counts only: page titles and texts stay out of logs.
    console.info(JSON.stringify({ ...event, outcome: "applied", changes: changes.length, ...outcome }));
  }
  catch (error) {
    console.error(JSON.stringify({ ...event, outcome: "failed", changes: changes.length, errorName: error instanceof Error ? error.name : "unknown" }));
    throw error;
  }
}
