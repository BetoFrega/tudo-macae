import { expect, test } from "vitest";
import { createClassifiedsPersistence, createClassifiedsCapabilities } from "../classifieds";
import { identityTrashRetentionMs } from "@tudomacae/advertiser-identity/identityTrash";
import { purgeTrashedIdentities } from "../lib/identityTrashPurge";
import { createClassifiedsIdentityTrashRegistry, createClassifiedsIdentityTrashStore } from "../lib/db/classifiedsIdentityTrash";
import { now, profile, category, save, adminActor, classifiedsDatabase } from "./classifiedsRuntimeHarness";

const owner = { ...adminActor, uid: "owner", admin: false, editor: false, emailVerified: true };
const listedAd = (id: string, profileId = "profile", status = "active") => ({ kind: "ad", id, body: {
  userId: "owner", advertiserProfileId: profileId, title: "Anúncio", text: "Texto", slug: id, categoryId: "category", subcategoryId: "subcategory", status, createdAt: now, images: [],
} });
const subcategory = { kind: "subcategory", id: "subcategory", namespace: "category", body: { name: "Subcategoria", slug: "subcategory", order: 1, isActive: true, categoryId: "category" } };

async function compose(at = now) {
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  const as = (actor?: typeof owner) => createClassifiedsCapabilities({ persistence, ...(actor ? { actor } : {}), correlationId: crypto.randomUUID(), now: () => at, offeringFlag: async () => "enabled" as const });
  return { persistence, titular: as(owner), visitor: as() };
}

test("a trashed identity leaves every public read with its ads and comes back as it was on restore", async () => {
  await save(profile(), category("category"), subcategory, listedAd("live"), listedAd("held", "profile", "paused"), profile("other"), listedAd("foreign", "other"));
  const { persistence, titular, visitor } = await compose();
  expect(await visitor.read("business.read", { id: "profile" })).not.toBeNull();

  expect(await titular.write("profiles.trash", { id: "profile" })).toMatchObject({ profileId: "profile", trashedAt: now, purgeAt: now + identityTrashRetentionMs, ads: expect.arrayContaining(["live", "held"]) });
  expect(await visitor.read("business.read", { id: "profile" })).toBeNull();
  expect(await visitor.read("profiles.public", { id: "profile" })).toBeNull();
  expect(await visitor.read("ads.read", { id: "live" })).toBeNull();
  expect(await visitor.read("ads.forProfile", { profileId: "profile" })).toEqual([]);
  expect(await visitor.read("ads.read", { id: "foreign" })).not.toBeNull();
  expect((await persistence.read("ad", "live"))?.body).toMatchObject({ status: "paused", trashRestoreStatus: "active" });
  await expect(titular.write("ads.status", { id: "live", status: "active" })).rejects.toMatchObject({ code: "conflict" });
  await expect(titular.write("ads.delete", { id: "live" })).rejects.toMatchObject({ code: "conflict" });
  expect(await titular.read("ads.forOwner", { userId: "owner" })).toEqual([expect.objectContaining({ id: "foreign" })]);
  await expect(titular.write("profiles.update", { id: "profile", title: "Outro", expectedRevision: 2 })).rejects.toMatchObject({ reason: "not-found" });
  expect(await titular.read("profiles.mine", null)).toEqual([expect.objectContaining({ id: "other" })]);
  expect(await titular.read("profiles.trashed", null)).toEqual([expect.objectContaining({ id: "profile", trashedAt: now })]);

  expect(await titular.write("profiles.restore", { id: "profile" })).toMatchObject({ trashedAt: null, ads: expect.arrayContaining(["live", "held"]) });
  expect(await visitor.read("business.read", { id: "profile" })).not.toBeNull();
  expect(await visitor.read("ads.read", { id: "live" })).toMatchObject({ status: "active" });
  expect((await persistence.read("ad", "held"))?.body).toMatchObject({ status: "paused" });
  expect((await persistence.read("ad", "held"))?.body).not.toHaveProperty("trashRestoreStatus");
});

test("only the titular trashes, and the hourly purge deletes the identity once the window closes", async () => {
  await save(profile(), category("category"), subcategory, listedAd("live"));
  const { persistence, titular } = await compose();
  const stranger = createClassifiedsCapabilities({ persistence, actor: { ...owner, uid: "stranger" }, correlationId: crypto.randomUUID(), now: () => now });
  await expect(stranger.write("profiles.trash", { id: "profile" })).rejects.toMatchObject({ reason: "not-found" });
  await titular.write("profiles.trash", { id: "profile" });

  expect(await purgeTrashedIdentities(persistence, now + identityTrashRetentionMs - 1, "early")).toBe(0);
  expect(await persistence.read("profile", "profile")).not.toBeNull();
  const late = await compose(now + identityTrashRetentionMs);
  await expect(late.titular.write("profiles.restore", { id: "profile" })).rejects.toMatchObject({ reason: "not-found" });
  expect(await purgeTrashedIdentities(persistence, now + identityTrashRetentionMs, "due")).toBe(1);
  expect(await persistence.read("profile", "profile")).toBeNull();
  expect((await persistence.page({ kind: "ad", profileId: "profile" })).items).toEqual([]);
  expect(await purgeTrashedIdentities(persistence, now + identityTrashRetentionMs, "again")).toBe(0);
});

test("releasing a stale purge entry keeps the one a later trash registered", async () => {
  await save(profile(), category("category"), subcategory, listedAd("live"));
  const { persistence, titular } = await compose();
  await titular.write("profiles.trash", { id: "profile" });
  await titular.write("profiles.restore", { id: "profile" });
  await titular.write("profiles.trash", { id: "profile" });
  const registry = createClassifiedsIdentityTrashRegistry(persistence);

  await registry.release("profile");

  expect(await registry.due(now + identityTrashRetentionMs, 10)).toEqual(["profile"]);
});

test("an identity whose purge fails stays registered without holding back the rest of the batch", async () => {
  await save(profile(), category("category"), subcategory, listedAd("live"));
  const { persistence, titular } = await compose();
  await persistence.transact(null, async (tx) => {
    // No owner and no claim state: the deletion preview refuses this incoherent identity.
    const { userId: _owner, ...unowned } = profile("broken").body;
    await tx.read("profile", "broken");
    await tx.read("operation", "broken", "identity_trash");
    tx.put({ kind: "profile", id: "broken", body: { ...unowned, trashedAt: now } });
    tx.put({ kind: "operation", id: "broken", namespace: "identity_trash", body: { purgeAt: now } });
    return null;
  });
  await titular.write("profiles.trash", { id: "profile" });
  const due = now + identityTrashRetentionMs;

  await expect(purgeTrashedIdentities(persistence, due, "batch")).rejects.toThrow("1 identity trash purges failed; 1 purged.");

  expect(await persistence.read("profile", "profile")).toBeNull();
  expect(await createClassifiedsIdentityTrashRegistry(persistence).due(due, 10)).toEqual(["broken"]);
});

test("a profile in the trash cannot be classified", async () => {
  await save(profile());
  const { titular } = await compose();
  await titular.write("profiles.trash", { id: "profile" });

  await expect(titular.write("profiles.classify", { id: "profile", identityType: "business" })).rejects.toMatchObject({ reason: "not-found" });
});

test("a postponed purge waits behind the older due ones", async () => {
  const { persistence } = await compose();
  const registry = createClassifiedsIdentityTrashRegistry(persistence);
  await persistence.transact(null, async (tx) => {
    for (const [id, purgeAt] of [["a", now + 1], ["b", now + 2]] as const) {
      await tx.read("operation", id, "identity_trash");
      tx.put({ kind: "operation", id, namespace: "identity_trash", body: { purgeAt } });
    }
    return null;
  });

  await registry.postpone("a", now + 3);

  expect(await registry.due(now + 5, 1)).toEqual(["b"]);
});

test("postponing a stale purge keeps the later deadline of a profile trashed again", async () => {
  await save(profile(), category("category"), subcategory, listedAd("live"));
  const { persistence, titular } = await compose();
  await titular.write("profiles.trash", { id: "profile" });
  const registry = createClassifiedsIdentityTrashRegistry(persistence);

  await registry.postpone("profile", now);

  expect(await registry.due(now + identityTrashRetentionMs - 1, 10)).toEqual([]);
  expect(await registry.due(now + identityTrashRetentionMs, 10)).toEqual(["profile"]);
});

test("an identity with more ads than one transaction holds is trashed and restored whole", async () => {
  const ids = Array.from({ length: 40 }, (_, index) => `ad-${index}`);
  await save(profile(), category("category"), subcategory);
  for (let start = 0; start < ids.length; start += 10) await save(...ids.slice(start, start + 10).map(id => listedAd(id)));
  const { persistence, titular, visitor } = await compose();

  expect((await titular.write("profiles.trash", { id: "profile" }) as { ads: string[] }).ads).toHaveLength(40);
  const statuses = await Promise.all(ids.map(async id => (await persistence.read("ad", id))?.body.status));
  expect(statuses.filter(status => status !== "paused")).toEqual([]);
  expect(await visitor.read("ads.forProfile", { profileId: "profile" })).toEqual([]);
  expect((await persistence.read("ad", "ad-39"))?.body).toMatchObject({ status: "paused", trashRestoreStatus: "active" });

  expect((await titular.write("profiles.restore", { id: "profile" }) as { ads: string[] }).ads).toHaveLength(40);
  expect((await persistence.read("ad", "ad-0"))?.body).toMatchObject({ status: "active" });
  expect((await persistence.read("ad", "ad-39"))?.body).not.toHaveProperty("trashRestoreStatus");
});

test("an interrupted restore keeps the ads hidden and the hourly maintenance brings them back", async () => {
  const ids = Array.from({ length: 20 }, (_, index) => `ad-${index}`);
  await save(profile(), category("category"), subcategory);
  for (let start = 0; start < ids.length; start += 10) await save(...ids.slice(start, start + 10).map(id => listedAd(id)));
  const { persistence, titular, visitor } = await compose();
  await titular.write("profiles.trash", { id: "profile" });
  let transactions = 0;
  const interrupted = { ...persistence, transact: (async (...args: Parameters<typeof persistence.transact>) => {
    if (++transactions > 1) throw new Error("interrupted");
    return persistence.transact(...args);
  }) as typeof persistence.transact };

  await expect(createClassifiedsIdentityTrashStore(interrupted, () => now).change("profile", ({ ads }) => ({
    trashedAt: null, purgeAt: null, ads: ads.flatMap(ad => ad.trashRestoreStatus ? [{ id: ad.id, status: ad.trashRestoreStatus, trashRestoreStatus: null }] : []),
  }))).rejects.toThrow("interrupted");
  const statuses = await Promise.all(ids.map(async id => (await persistence.read("ad", id))?.body));
  expect(statuses.filter(body => body?.status === "active" && body.trashRestoreStatus === undefined)).toHaveLength(14);
  expect(statuses.filter(body => body?.trashRestoreStatus !== undefined)).toHaveLength(6);
  expect(await visitor.read("business.read", { id: "profile" })).not.toBeNull();

  await purgeTrashedIdentities(persistence, now, "finish");

  const restored = await Promise.all(ids.map(async id => (await persistence.read("ad", id))?.body));
  expect(restored.filter(body => body?.status !== "active" || body.trashRestoreStatus !== undefined)).toEqual([]);
  expect(await createClassifiedsIdentityTrashRegistry(persistence).due(now + identityTrashRetentionMs, 10)).toEqual([]);
});

test("restoring a referred Business that has a published Ad credits its referrer at once while the points store is open", async () => {
  const referrer = { ...profile("trilhas"), body: { ...profile("trilhas").body, userId: "guide" } };
  const referred = { ...profile("profile"), body: { ...profile("profile").body, referredBy: "trilhas" } };
  const published = { ...listedAd("live"), body: { ...listedAd("live").body, publicationState: "published" } };
  await save(category("category"), subcategory, referrer, referred, published);
  const database = await classifiedsDatabase();
  const persistence = createClassifiedsPersistence({ database });
  const titular = createClassifiedsCapabilities({ persistence, database, actor: owner, correlationId: crypto.randomUUID(), now: () => now, offeringFlag: async () => "enabled" as const, pointsStoreReleased: async () => true });
  await titular.write("profiles.trash", { id: "profile" });
  const credits = async () => (await database.prepare("SELECT count(*) AS credits FROM classifieds_referral_credits WHERE referrer_id = 'trilhas'").first())?.credits;
  expect(await credits()).toBe(0);
  await titular.write("profiles.restore", { id: "profile" });
  expect(await credits()).toBe(1);
});
