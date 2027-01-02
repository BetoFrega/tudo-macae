import { expect, test, vi } from "vitest";
import { createClassifiedsCapabilities, createClassifiedsPersistence } from "../classifieds";
import { consumeSiteSearchChanges, publishingSearchChanges, searchChangesOf, type SiteSearchChange, type SiteSearchIndexWriter } from "../lib/siteSearchChanges";
import { ad, adminActor, category, classifiedsDatabase, call, profile, save } from "./classifiedsRuntimeHarness";

const subcategory = (id: string, categoryId: string, isActive = true) => ({ kind: "subcategory", id, namespace: categoryId, body: { name: id, slug: id, order: 1, isActive, categoryId } });
const env = { WORKERS_ENVIRONMENT: "test" } as unknown as Env;

async function seed(...records: object[]) {
  const result = await call({ action: "importRecords", records });
  expect(result.error, result.message).toBeUndefined();
}

async function seedCatalog() {
  const bakery = profile("bakery");
  const listed = ad("listed", "bakery");
  await seed(
    { ...category("food"), body: { ...category("food").body, name: "Alimentação" } },
    { ...subcategory("bakeries", "food"), body: { ...subcategory("bakeries", "food").body, name: "Padarias" } },
    subcategory("retired", "food", false),
    { ...bakery, body: { ...bakery.body, title: "Padaria do Clóvis", activityAreas: [{ categoryId: "food", subcategoryId: "bakeries" }] } },
    { kind: "catalog", id: "bakery", body: { withdrawn: false, revision: 1, items: [
      { id: "bread", name: "Pão de fermentação natural", description: "Sai às 7h.", price: { mode: "on_request" }, visible: true },
      { id: "draft", name: "Rascunho", description: "Ainda oculto.", price: { mode: "on_request" }, visible: false },
    ] } },
    { ...profile("no-contact"), body: { ...profile("no-contact").body, contacts: [] } },
    { ...listed, body: { ...listed.body, title: "Bolo de pote", slug: "bolo-de-pote", text: "Bolos caseiros.", categoryId: "food", subcategoryId: "bakeries",
      images: [{ id: "cake", path: "ad-images/listed/photo.jpg", order: 0, title: "Recheio", description: "Doce de leite." }] } },
    { ...ad("paused", "bakery"), body: { ...ad("paused", "bakery").body, status: "paused", slug: "paused", text: "", categoryId: "food", subcategoryId: "bakeries", images: [] } },
  );
}

function fakeIndex() {
  const stored = { upserted: 0, removed: 0, unchanged: 0 };
  return {
    upsert: vi.fn<SiteSearchIndexWriter["upsert"]>(async documents => ({ ...stored, upserted: documents.length })),
    remove: vi.fn<SiteSearchIndexWriter["remove"]>(async ids => ({ ...stored, removed: ids.length })),
    retain: vi.fn<SiteSearchIndexWriter["retain"]>(async () => ({ ...stored, removed: 1 })),
  };
}

function fakeQueue() {
  const sent: SiteSearchChange[] = [];
  return { sent, sendBatch: vi.fn(async (messages: Iterable<MessageSendRequest<SiteSearchChange>>) => {
    sent.push(...[...messages].map(message => message.body));
    return { metadata: { metrics: { backlogCount: 0, backlogBytes: 0, oldestMessageTimestamp: undefined } } } as unknown as QueueSendBatchResponse;
  }) };
}

function batchOf(...bodies: unknown[]) {
  const messages = bodies.map(body => ({ body, attempts: 1, ack: vi.fn() }));
  return { messages, batch: { messages } as unknown as MessageBatch<unknown> };
}

async function consumer() {
  const database = await classifiedsDatabase();
  const index = fakeIndex();
  const queue = fakeQueue();
  return { index, queue, consume: (batch: MessageBatch<unknown>) => consumeSiteSearchChanges(batch, env, {
    classifiedsPersistence: () => createClassifiedsPersistence({ database }), siteSearchIndex: () => index, siteSearchChanges: () => queue,
    classifiedsOfferingFlag: () => async () => "enabled",
  }) };
}

test("each kind of write names the search pages it may change, from its real input and result", () => {
  expect(searchChangesOf("categories.update", { id: "food" }, null)).toEqual([{ kind: "all" }]);
  // Identity deletion removes a Business with all its Ads, so the index rebuilds.
  expect(searchChangesOf("profiles.identity.delete", { id: "account" }, null)).toEqual([{ kind: "all" }]);
  expect(searchChangesOf("offerings.visibility", { businessId: "bakery" }, { revision: 2, items: [{ id: "bread" }] })).toEqual([{ kind: "business", id: "bakery" }]);
  expect(searchChangesOf("profiles.create", {}, "new")).toEqual([{ kind: "business", id: "new" }]);
  expect(searchChangesOf("profiles.admin.create", {}, { profileId: "claimable" })).toEqual([{ kind: "business", id: "claimable" }]);
  expect(searchChangesOf("publications.profile", { id: "draft" }, "chosen")).toEqual([{ kind: "business", id: "draft" }, { kind: "business", id: "chosen" }]);
  expect(searchChangesOf("ads.create", { id: "created" }, { id: "created", slug: "bolo" })).toEqual([{ kind: "ad", id: "created" }]);
  expect(searchChangesOf("businessTypeRequests.decide", { id: "bakery" }, { previous: [], current: [] })).toEqual([{ kind: "all" }]);
  expect(searchChangesOf("claims.submit", { businessId: "bakery" }, null)).toEqual([]);
});

test("a committed write queues its pages with its request id, and a failed send never fails the write", async () => {
  await seedCatalog();
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  const owner = createClassifiedsCapabilities({ persistence, correlationId: "write", actor: { ...adminActor, uid: "owner", admin: false, editor: false } });
  const queue = fakeQueue();
  const failed = vi.fn();
  await publishingSearchChanges(owner, queue, "request-1", failed).write("ads.status", { id: "listed", status: "paused" });
  expect(queue.sent).toEqual([{ kind: "ad", id: "listed", correlationId: "request-1" }]);

  const broken = { sendBatch: async () => Promise.reject(new TypeError("queue down")) };
  await publishingSearchChanges(owner, broken, "request-2", failed).write("ads.status", { id: "listed", status: "paused" });
  expect(failed).toHaveBeenCalledWith("ads.status", 1, expect.any(TypeError));
});

test.each([
  ["profiles.trash", "profiles.restore", { id: "bakery" }, {}],
  ["moderation.hide", "moderation.restore", { kind: "business", id: "bakery", reason: "Golpe" }, { rule: "misleading" }],
] as const)("%s and %s of a Business update its page and its Ads', without a rebuild", async (leave, comeBack, input, leaveInput) => {
  await seedCatalog();
  await seed(profile("florist"), ad("rose", "florist"));
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  const actor = leave === "profiles.trash" ? { ...adminActor, uid: "owner", admin: false, editor: false } : adminActor;
  const capabilities = createClassifiedsCapabilities({ persistence, correlationId: "write", actor, moderationReleased: async () => true });
  const pages = [{ kind: "business", id: "bakery" }, { kind: "ad", id: "listed" }, { kind: "ad", id: "paused" }];
  const { index, consume } = await consumer();
  vi.spyOn(console, "info").mockImplementation(() => {});
  const write = async (operation: typeof leave | typeof comeBack, value: object) => {
    const queue = fakeQueue();
    await publishingSearchChanges(capabilities, queue, undefined, vi.fn()).write(operation, value);
    expect(queue.sent).toHaveLength(pages.length);
    expect(queue.sent).toEqual(expect.arrayContaining(pages));
    await consume(batchOf(...queue.sent).batch);
  };

  await write(leave, { ...input, ...leaveInput });
  expect(index.upsert).not.toHaveBeenCalled();
  expect(index.remove.mock.lastCall![0].toSorted()).toEqual(["ad:listed", "ad:paused", "business:bakery"]);
  // A repeated write queues the same pages, which repairs a send that failed.
  await write(leave, { ...input, ...leaveInput });
  await write(comeBack, input);
  expect(index.upsert.mock.lastCall![0].map(document => document.id).toSorted()).toEqual(["ad:listed", "business:bakery"]);
  expect(index.remove).toHaveBeenLastCalledWith(["ad:paused"], expect.any(String));
  expect(index.retain).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

test("an Ad published while its Business is being hidden leaves the index with the others, past one page of Ads", async () => {
  await seedCatalog();
  const earlier = Array.from({ length: 30 }, (_, index) => `earlier-${index}`);
  for (let start = 0; start < earlier.length; start += 10) await seed(...earlier.slice(start, start + 10).map(id => ad(id, "bakery")));
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  let raced = false;
  // The audit is read after the Ads and before the commit.
  const racing: typeof persistence = { ...persistence, transact: (intent, decide) => persistence.transact(intent, tx => decide({ ...tx, read: async (kind, id, namespace) => {
    if (kind === "audit" && !raced) {
      raced = true;
      await save(ad("late", "bakery"));
    }
    return tx.read(kind, id, namespace);
  } })) };
  const admin = createClassifiedsCapabilities({ persistence: racing, correlationId: "race", actor: adminActor, moderationReleased: async () => true });
  const queue = fakeQueue();
  await publishingSearchChanges(admin, queue, undefined, vi.fn()).write("moderation.hide", { kind: "business", id: "bakery", rule: "misleading", reason: "Golpe" });
  expect(raced).toBe(true);
  const { index, consume } = await consumer();
  vi.spyOn(console, "info").mockImplementationOnce(() => {});
  await consume(batchOf(...queue.sent).batch);
  expect(index.upsert).not.toHaveBeenCalled();
  expect(index.remove.mock.lastCall![0].toSorted()).toEqual(["business:bakery", "ad:listed", "ad:paused", "ad:late", ...earlier.map(id => `ad:${id}`)].toSorted());
});

test("the consumer indexes a page's full public content and removes pages no longer public", async () => {
  await seedCatalog();
  const { index, consume } = await consumer();
  const info = vi.spyOn(console, "info").mockImplementation(() => {});
  await consume(batchOf({ kind: "business", id: "bakery" }, { kind: "ad", id: "listed" }, { kind: "ad", id: "paused" }, { kind: "business", id: "never-existed" }).batch);
  const [documents] = index.upsert.mock.calls[0]!;
  expect(Object.fromEntries(documents.map(document => [document.id, document.text]))).toEqual({
    "business:bakery": "Padaria do Clóvis\nDescrição\nAlimentação › Padarias\nPão de fermentação natural: Sai às 7h.",
    "ad:listed": "Bolo de pote\nBolos caseiros.\nAlimentação › Padarias\nRecheio: Doce de leite.",
  });
  expect(index.remove).toHaveBeenCalledWith(["ad:paused", "business:never-existed"], expect.any(String));
  const event = JSON.parse(String(info.mock.calls.at(-1)![0]));
  expect(event).toMatchObject({ event: "site_search_change", outcome: "applied", changes: 4, upserted: 2, removed: 2, failed: 0 });
  expect(JSON.stringify(event)).not.toContain("Clóvis");
  info.mockRestore();
});

test("a production journey's Business and Anúncio leave the index", async () => {
  const bakery = profile("bakery");
  const listed = ad("listed", "bakery");
  await seed({ ...category("food"), body: { ...category("food").body, name: "Alimentação" } }, subcategory("bakeries", "food"),
    { ...bakery, body: { ...bakery.body, activityAreas: [{ categoryId: "food", subcategoryId: "bakeries" }], testFixture: true } },
    { ...listed, body: { ...listed.body, title: "Bolo de pote", slug: "bolo-de-pote", text: "Bolos caseiros.", categoryId: "food", subcategoryId: "bakeries", images: [], testFixture: true } });
  const { index, consume } = await consumer();
  vi.spyOn(console, "info").mockImplementationOnce(() => {});
  await consume(batchOf({ kind: "business", id: "bakery" }, { kind: "ad", id: "listed" }).batch);
  expect(index.upsert).not.toHaveBeenCalled();
  expect(index.remove).toHaveBeenCalledWith(["business:bakery", "ad:listed"], expect.any(String));
});

test("a rebuild indexes the pages without an entity, queues every public entity past one page, and drops the rest", async () => {
  await seedCatalog();
  // One more than a discovery page, so the read must follow the page position.
  await seed(...Array.from({ length: 31 }, (_, position) => {
    const record = ad(`many-${String(position).padStart(2, "0")}`, "bakery");
    return { ...record, body: { ...record.body, createdAt: record.body.createdAt - position - 1, slug: record.id, text: "", categoryId: "food", subcategoryId: "bakeries", images: [] } };
  }));
  const { index, queue, consume } = await consumer();
  vi.spyOn(console, "info").mockImplementation(() => {});
  await consume(batchOf({ kind: "all" }).batch);
  expect(index.upsert.mock.calls[0]![0].map(page => page.path)).toEqual([
    "/", "/negocios", "/termos-e-condicoes", "/politica-de-privacidade", "/categoria/food/food", "/categoria/food/food/bakeries/bakeries",
  ]);
  expect(queue.sent.filter(change => change.kind === "business")).toEqual([{ kind: "business", id: "bakery", correlationId: expect.any(String) }]);
  expect(queue.sent.filter(change => change.kind === "ad")).toHaveLength(32);
  const [retained] = index.retain.mock.calls[0]!;
  expect(retained).toHaveLength(6 + 1 + 32);
  expect(retained).toContain("ad:listed");
  expect(retained).not.toContain("ad:paused");
  vi.restoreAllMocks();
});

test("an unreadable offering flag retries only that Business, so its offerings are never dropped", async () => {
  await seedCatalog();
  const database = await classifiedsDatabase();
  const index = fakeIndex();
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const { batch, messages } = batchOf({ kind: "business", id: "bakery", correlationId: "request-1" }, { kind: "ad", id: "listed" });
  const retries = messages.map(message => Object.assign(message, { retry: vi.fn() }));
  await consumeSiteSearchChanges(batch, env, { classifiedsPersistence: () => createClassifiedsPersistence({ database }), siteSearchIndex: () => index,
    siteSearchChanges: () => fakeQueue(), classifiedsOfferingFlag: () => async () => "unavailable" });
  expect(retries.map(message => message.retry.mock.calls.length)).toEqual([1, 0]);
  expect(index.upsert.mock.calls[0]![0].map(document => document.id)).toEqual(["ad:listed"]);
  expect(JSON.parse(String(error.mock.calls[0]![0]))).toMatchObject({ outcome: "partial", failed: 1, writeCorrelationIds: ["request-1"] });
  error.mockRestore();
});

test("a malformed message is acknowledged once, and a failed index write retries the batch", async () => {
  await seedCatalog();
  const { index, consume } = await consumer();
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const { batch, messages } = batchOf({ kind: "ad" }, { kind: "ad", id: "listed" });
  index.upsert.mockRejectedValueOnce(new RangeError("index down"));
  await expect(consume(batch)).rejects.toBeInstanceOf(RangeError);
  expect(messages.map(message => message.ack.mock.calls.length)).toEqual([1, 0]);
  expect(error.mock.calls.map(([line]) => JSON.parse(String(line)))).toMatchObject([
    { event: "site_search_change", outcome: "malformed" },
    { event: "site_search_change", outcome: "failed", changes: 1, attempts: 1, errorName: "RangeError" },
  ]);
  error.mockRestore();
});
