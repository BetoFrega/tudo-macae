import { expect, test } from "vitest";
import { createClassifiedsPersistence } from "../classifieds";
import type { RecordInput, RecordQuery } from "@tudomacae/classifieds-persistence";
import { adFields, call, capability, category, classifiedsDatabase, now, ownerActor, profile } from "./classifiedsRuntimeHarness";

const areaIds = ["one", "two", "three"];
const activityAreas = areaIds.map(subcategoryId => ({ categoryId: "category", subcategoryId }));
const business = (id: string, extra: object = {}) => ({ ...profile(id), body: { ...profile(id).body, activityAreas, ...extra } });
const ad = (id: string, profileId: string) => ({ kind: "ad", id, body: { ...adFields, advertiserProfileId: profileId, subcategoryId: "one", slug: id, userId: "owner", status: "active", createdAt: now, images: [] } });

async function seed(...records: object[]) {
  const result = await call({ action: "importRecords", records });
  expect(result.error, result.message).toBeUndefined();
}

const anonymous = { actor: undefined };
const owner = { actor: ownerActor };

// Each D1 batch is a round trip to the primary, tens of milliseconds from the visitor's data center.
// Awaiting a read inside a loop, or one that does not depend on the previous, raises these numbers.
test.each([
  { operation: "business.read", input: { id: "ana" }, actor: anonymous, roundTrips: 2 },
  { operation: "business.referralPartners", input: { id: "ana" }, actor: anonymous, roundTrips: 2 },
  { operation: "profiles.area", input: activityAreas[0], actor: anonymous, roundTrips: 1 },
  { operation: "profiles.forOwner", input: { userId: "owner" }, actor: owner, roundTrips: 1 },
  { operation: "ads.forOwner", input: { userId: "owner" }, actor: owner, roundTrips: 2 },
  { operation: "ads.forProfile", input: { profileId: "ana" }, actor: anonymous, roundTrips: 1 },
  { operation: "ads.page", input: { scope: { kind: "all" }, limit: 20 }, actor: anonymous, roundTrips: 1 },
])("$operation reads D1 in $roundTrips round trip(s), whatever the number of Áreas, Perfis and Anúncios", async ({ operation, input, actor, roundTrips }) => {
  const profiles = [business("trilhas"), business("ana", { referredBy: "trilhas" }), ...["bia", "caio", "duda"].map(id => business(id, { referredBy: "ana" }))];
  await seed(
    category("category"), ...areaIds.map(id => ({ kind: "subcategory", id, namespace: "category", body: { name: id, slug: id, order: 1, isActive: true, categoryId: "category" } })),
    ...profiles, ...profiles.map(({ id }) => ad(`ad-${id}`, id)),
  );

  const result = await capability(operation, input, actor);

  expect(result.error, result.message).toBeUndefined();
  expect(JSON.stringify(result.value)).toContain(operation === "business.referralPartners" ? "trilhas" : "ana");
  expect(result.metrics).toHaveLength(roundTrips);
});

test("a page names a next one only when more records follow it", async () => {
  const store = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  await seed(...["a", "b", "c", "d"].map(id => profile(id)));
  const pageIds = async (query: Partial<RecordQuery>) => {
    const page = await store.page({ kind: "profile", ...query });
    return { ids: page.items.map(item => item.id), next: page.next };
  };

  const first = await pageIds({ limit: 2 });
  expect(first).toEqual({ ids: ["a", "b"], next: expect.any(String) });
  expect(await pageIds({ limit: 2, after: first.next! })).toEqual({ ids: ["c", "d"], next: undefined });
  expect(await pageIds({ limit: 4 })).toEqual({ ids: ["a", "b", "c", "d"], next: undefined });
  expect(await pageIds({ ownerId: "nobody" })).toEqual({ ids: [], next: undefined });
});

test("a page the byte window cut short names a next one", async () => {
  const store = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  const heavy = (id: string): RecordInput => ({ kind: "profile", id, body: { ...profile(id).body, description: "x".repeat(700_000) } });
  await store.importRecord(heavy("a"));
  await store.importRecord(heavy("b"));

  const first = await store.page({ kind: "profile" });
  expect(first.items.map(item => item.id)).toEqual(["a"]);
  const second = await store.page({ kind: "profile", after: first.next! }, first.version);
  expect(second.items.map(item => item.id)).toEqual(["b"]);
  expect(second.next).toBeUndefined();
});

test("a transaction reads a record once for every caller that asks for it at the same time", async () => {
  const store = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  await seed(profile("ana"));

  // More callers than the 32 reads one transaction may make.
  const { value } = await store.transact(null, async tx => (await Promise.all(Array.from({ length: 40 }, () => tx.read("profile", "ana")))).map(record => record?.id ?? null));

  expect(value).toEqual(Array.from({ length: 40 }, () => "ana"));
});
