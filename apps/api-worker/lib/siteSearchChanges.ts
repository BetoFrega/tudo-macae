import type { AdData } from "@tudomacae/ads/types";
import type { BusinessPublicData } from "@tudomacae/advertiser-identity/business";
import type { CatalogFlagDecision } from "@tudomacae/advertiser-identity/offeringCatalog";
import type { CategoryWithSubcategories } from "@tudomacae/categories/categoryCatalog";
import type { ClassifiedsWriteOperation } from "@tudomacae/classifieds-client/protocol";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import { adSearchDocument, businessSearchDocument, staticPageSearchDocuments, taxonomySearchDocuments, type SearchTaxonomy, type SiteSearchDocument } from "@tudomacae/site-search/documents";
import { z } from "zod";
import { createClassifiedsCapabilities } from "./classifiedsCapabilities";
import { createClassifiedsAdStores } from "./db/classifiedsAds";
import { eventOrigin } from "./eventOrigin";

// The writer's request id follows the change, so a write can be traced to its index update.
const correlationId = z.string().min(1).max(128).optional();
/** One public entity whose search page must match its current state, or a full rebuild. */
export const siteSearchChange = z.union([
  z.strictObject({ kind: z.enum(["business", "ad"]), id: z.string().min(1).max(256), correlationId }),
  z.strictObject({ kind: z.literal("all"), correlationId }),
]);
export type SiteSearchChange = z.infer<typeof siteSearchChange>;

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
  "publications.profile", "profiles.create", "profiles.update", "profiles.classify", "profiles.admin.create", "profiles.admin.update", "profiles.admin.delete",
  "offerings.save", "offerings.visibility", "offerings.enablement",
]);
const adOperations = new Set<ClassifiedsWriteOperation>([
  "ads.create", "ads.update", "ads.status", "ads.delete", "publications.publish", "publications.delete", "publications.photos",
]);
// Renaming or retiring a Category changes every page labelled with it. Identity deletion
// leaves no Ads to list; a rebuild drops every page without an entity.
const rebuildOperations = new Set<ClassifiedsWriteOperation>(["profiles.identity.delete",
  "categories.create", "categories.update", "categories.delete", "categories.seed",
  "subcategories.create", "subcategories.update", "subcategories.delete",
]);
const trashResult = z.object({ profileId: z.string(), ads: z.array(z.string()) });
const moderationResult = z.object({ kind: z.enum(["business", "ad"]), id: z.string(), ads: z.array(z.string()) });
const queueBatch = 100;

/** Ids a write names: in its input, or in its result when the write creates the entity. */
function namedIds(input: unknown, result: unknown) {
  const fields = (value: unknown) => (value && typeof value === "object" ? value as Record<string, unknown> : {});
  const candidates = [fields(input).id, fields(input).businessId, fields(input).profileId,
    result, fields(result).id, fields(result).profileId, fields(result).adId, fields(result).businessId];
  return [...new Set(candidates.flatMap(value => (typeof value === "string" && value.trim() ? [value.trim()] : [])))];
}

function businessWithAds(id: string, ads: string[]): SiteSearchChange[] {
  return [{ kind: "business", id }, ...ads.map(ad => ({ kind: "ad" as const, id: ad }))];
}

/** The search pages a committed write may have changed; reading each one's current state decides what happens to it. */
export function searchChangesOf(operation: ClassifiedsWriteOperation, input: unknown, result: unknown): SiteSearchChange[] {
  if (rebuildOperations.has(operation)) return [{ kind: "all" }];
  if (operation === "profiles.trash" || operation === "profiles.restore") {
    const { profileId, ads } = trashResult.parse(result);
    return businessWithAds(profileId, ads);
  }
  if (operation === "moderation.hide" || operation === "moderation.restore") {
    const target = moderationResult.parse(result);
    return target.kind === "ad" ? [{ kind: "ad", id: target.id }] : businessWithAds(target.id, target.ads);
  }
  const kind = businessOperations.has(operation) ? "business" : adOperations.has(operation) ? "ad" : undefined;
  return kind ? namedIds(input, result).map(id => ({ kind, id })) : [];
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
export function publishingSearchChanges(capabilities: Capabilities, queue: SiteSearchChangeQueue | undefined, correlationId: string | undefined,
  reportFailed: (operation: ClassifiedsWriteOperation, count: number, error: unknown) => void): Capabilities {
  if (!queue) return capabilities;
  return {
    ...capabilities,
    async write(operation, input) {
      const result = await capabilities.write(operation, input);
      const changes = searchChangesOf(operation, input, result).map(change => ({ ...change, ...(correlationId ? { correlationId } : {}) }));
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

async function businessDocument(reader: Capabilities, dependencies: IndexingDependencies, taxonomy: SearchTaxonomy, id: string) {
  const business = await readOrNull<BusinessPublicData>(() => reader.read("business.read", { id }));
  if (!business || business.testFixture) return undefined;
  // The public read treats an unreadable flag as "no offerings"; indexing that would drop them until the next write.
  if (await dependencies.offeringFlag?.(id).catch(() => "unavailable" as const) === "unavailable") throw new Error("Offering flag unavailable");
  const offerings = await readOrNull<{ items: Array<{ name: string; description: string }> }>(() => reader.read("offerings.public", { businessId: id }));
  return businessSearchDocument({ ...business, ...(offerings ? { offerings: offerings.items } : {}) }, taxonomy);
}

async function adDocument(reader: Capabilities, taxonomy: SearchTaxonomy, id: string) {
  const ad = await readOrNull<AdData>(() => reader.read("ads.read", { id }));
  return ad?.status === "active" && !ad.testFixture ? adSearchDocument(ad, taxonomy) : undefined;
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
 * Drops every page no longer public, indexes the pages without an entity, then queues one change per
 * public Business and Ad. The fan-out runs last, so a retried rebuild repeats it only when it failed.
 */
async function rebuild(dependencies: IndexingDependencies, reader: Capabilities, taxonomy: SearchTaxonomy) {
  const pages = [...staticPageSearchDocuments(), ...taxonomySearchDocuments(taxonomy)];
  const businesses = (await reader.read("business.sitemap", null) as Array<{ id: string }>).map(business => business.id);
  const ads = await publicAdIds(dependencies.persistence);
  const retained = await dependencies.index.retain([...pages.map(page => page.id), ...businesses.map(id => `business:${id}`), ...ads.map(id => `ad:${id}`)], dependencies.correlationId);
  await dependencies.index.upsert(pages, dependencies.correlationId);
  const correlation = { correlationId: dependencies.correlationId };
  await sendChanges(dependencies.queue, [...businesses.map(id => ({ kind: "business" as const, id, ...correlation })), ...ads.map(id => ({ kind: "ad" as const, id, ...correlation }))]);
  return { documents: pages.length, queued: businesses.length + ads.length, removed: retained.removed, failed: [] as SiteSearchChange[] };
}

/**
 * Brings each changed page to its entity's current public state; a page whose entity is no longer public
 * leaves the index. A change whose entity cannot be read is returned in `failed`, so only it retries.
 */
export async function applySiteSearchChanges(changes: SiteSearchChange[], dependencies: IndexingDependencies) {
  const reader = createClassifiedsCapabilities({ persistence: dependencies.persistence, correlationId: dependencies.correlationId,
    ...(dependencies.offeringFlag ? { offeringFlag: dependencies.offeringFlag } : {}) });
  const taxonomy = { categories: await reader.read("categories.catalog", null) as CategoryWithSubcategories[] };
  if (changes.some(change => change.kind === "all")) return { rebuilt: true, ...await rebuild(dependencies, reader, taxonomy) };
  const documents: SiteSearchDocument[] = [];
  const removals: string[] = [];
  const failed: SiteSearchChange[] = [];
  for (const change of changes as Array<SiteSearchChange & { id: string }>) {
    const document = await (change.kind === "business" ? businessDocument(reader, dependencies, taxonomy, change.id) : adDocument(reader, taxonomy, change.id))
      .catch(() => (failed.push(change), null));
    if (document) documents.push(document);
    else if (document === undefined) removals.push(`${change.kind}:${change.id}`);
  }
  const unique = <T extends { id: string } | string>(items: T[]) => [...new Map(items.map(item => [typeof item === "string" ? item : item.id, item])).values()];
  const none = { upserted: 0, unchanged: 0, removed: 0 };
  const upserted = documents.length ? await dependencies.index.upsert(unique(documents), dependencies.correlationId) : none;
  const removed = removals.length ? await dependencies.index.remove(unique(removals), dependencies.correlationId) : none;
  return { rebuilt: false, upserted: upserted.upserted, unchanged: upserted.unchanged, removed: removed.removed, failed };
}

type ConsumerDependencies = {
  classifiedsPersistence?: (env: Env) => ClassifiedsPersistence;
  siteSearchIndex?: (env: Env) => SiteSearchIndexWriter | undefined;
  siteSearchChanges?: (env: Env) => SiteSearchChangeQueue | undefined;
  classifiedsOfferingFlag?: (env: Env) => (id: string) => Promise<CatalogFlagDecision>;
};

function changeEvent(env: Env) {
  return { event: "site_search_change", ...eventOrigin(env), correlationId: crypto.randomUUID() };
}

/** A malformed body is acknowledged and logged, since retrying cannot fix it. */
function validMessages(batch: MessageBatch<unknown>, event: ReturnType<typeof changeEvent>) {
  return batch.messages.flatMap((message) => {
    const parsed = siteSearchChange.safeParse(message.body);
    if (parsed.success) return [{ message, change: parsed.data }];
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

/**
 * Consumes one queue batch. A change whose entity cannot be read retries alone; a failed index write
 * throws, so the Queue retries the batch and finally dead-letters it.
 */
export async function consumeSiteSearchChanges(batch: MessageBatch<unknown>, env: Env, dependencies: ConsumerDependencies) {
  const event = changeEvent(env);
  const received = validMessages(batch, event);
  if (!received.length) return;
  // Ids only: they join this batch's log lines to the writes that produced them.
  const context = { ...event, changes: received.length, attempts: Math.max(...received.map(({ message }) => message.attempts)),
    writeCorrelationIds: [...new Set(received.flatMap(({ change }) => (change.correlationId ? [change.correlationId] : [])))] };
  try {
    const { failed, ...outcome } = await applySiteSearchChanges(received.map(({ change }) => change), indexingDependencies(env, dependencies, event.correlationId));
    for (const { message, change } of received) if (failed.includes(change)) message.retry();
    // Counts only: page titles and texts stay out of logs.
    console[failed.length ? "error" : "info"](JSON.stringify({ ...context, outcome: failed.length ? "partial" : "applied", ...outcome, failed: failed.length }));
  }
  catch (error) {
    console.error(JSON.stringify({ ...context, outcome: "failed", errorName: error instanceof Error ? error.name : "unknown" }));
    throw error;
  }
}
