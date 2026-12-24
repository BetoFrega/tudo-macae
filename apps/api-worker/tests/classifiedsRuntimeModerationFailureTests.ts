import { expect, test, vi } from "vitest";
import { createClassifiedsPersistence, createClassifiedsCapabilities } from "../classifieds";
import { administratorDigestMail } from "../lib/administratorDigestMail";
import { contentModerationReleased } from "../lib/contentModerationRelease";
import { createClassifiedsAdministratorDigestStore } from "../lib/db/classifiedsAdministratorDigest";
import { ad, adminActor, classifiedsDatabase, now, ownerActor, profile, save } from "./classifiedsRuntimeHarness";

test("hiding clears the cached photos of the Negócio and its ads, and a failed purge keeps the hide", async () => {
  const image = (path: string, pending = false) => ({ id: path, path, order: 0, ...(pending ? { pending } : {}) });
  const pictured = (id: string) => ({ ...ad(id), body: { ...ad(id).body, advertiserProfileId: "profile", text: "Texto", categoryId: "category", subcategoryId: "subcategory", images: [image(`ad-images/${id}/a.webp`), image(`ad-images/${id}/b.webp`, true)] } });
  await save({ ...profile(), body: { ...profile().body, photoPath: "profile-photos/profile/p.webp" } }, pictured("live"), pictured("own"));
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  const purged: string[][] = [];
  let causes = ["worker_authorization"];
  const admin = createClassifiedsCapabilities({ persistence, actor: adminActor, correlationId: "purge", moderationReleased: async () => true, now: () => now, purgeCachedPhotos: async (photos) => {
    purged.push(photos.map(photo => photo.path).sort());
    return causes;
  } });
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    await admin.write("moderation.hide", { kind: "ad", id: "own", rule: "misleading", reason: "Golpe" });
    expect(await admin.write("moderation.hide", { kind: "business", id: "profile", rule: "misleading", reason: "Golpe" })).toMatchObject({ hidden: true });
    expect(warn.mock.calls.map(([line]) => JSON.parse(String(line)) as unknown)).toContainEqual(expect.objectContaining({ event: "moderation_photo_purge_failed", targetId: "own", causeCode: "worker_authorization" }));
    const photoPurge = async () => ((await persistence.read("ad", "own"))?.body.moderation as { photoPurge?: unknown } | undefined)?.photoPurge;
    expect(await photoPurge()).toEqual({ startedAt: now, failed: true });
    causes = [];
    await admin.write("moderation.clearPhotos", { kind: "ad", id: "own" });
    expect(await photoPurge()).toBeUndefined();
    await expect(admin.write("moderation.clearPhotos", { kind: "ad", id: "live" })).rejects.toMatchObject({ code: "not-hidden" });
    const titular = createClassifiedsCapabilities({ persistence, actor: ownerActor, correlationId: "purge" });
    await expect(titular.write("moderation.clearPhotos", { kind: "ad", id: "own" })).rejects.toMatchObject({ code: "forbidden" });
  }
  finally {
    warn.mockRestore();
  }
  expect(purged).toEqual([["ad-images/own/a.webp"], ["ad-images/live/a.webp", "ad-images/own/a.webp", "profile-photos/profile/p.webp"], ["ad-images/own/a.webp"]]);
});

test("the hide answers before a slow purge ends, already carrying it as pending", async () => {
  await save(profile());
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  const purge = Promise.withResolvers<string[]>();
  const background: Promise<unknown>[] = [];
  const admin = createClassifiedsCapabilities({ persistence, actor: adminActor, correlationId: "slow", moderationReleased: async () => true, now: () => now, purgeCachedPhotos: () => purge.promise, waitUntil: work => void background.push(work) });
  expect(await admin.write("moderation.hide", { kind: "business", id: "profile", rule: "misleading", reason: "Golpe" })).toMatchObject({ hidden: true });
  const stored = async () => (await persistence.read("profile", "profile"))?.body.moderation;
  expect(await stored()).toMatchObject({ photoPurge: { startedAt: now } });
  purge.resolve([]);
  await Promise.all(background);
  expect(await stored()).toEqual({ hiddenAt: now, rule: "misleading", reason: "Golpe" });
});

test("a purge that outlives its hide leaves the pending state of the next hide", async () => {
  await save(profile());
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  const purges = [Promise.withResolvers<string[]>(), Promise.withResolvers<string[]>()];
  const running = [...purges];
  const background: Promise<unknown>[] = [];
  let clock = now;
  const admin = createClassifiedsCapabilities({ persistence, actor: adminActor, correlationId: "overlap", moderationReleased: async () => true, now: () => clock, purgeCachedPhotos: () => running.shift()!.promise, waitUntil: work => void background.push(work) });
  const target = { kind: "business", id: "profile" };
  const hide = async () => {
    const remaining = running.length - 1;
    const purge = background.length;
    await admin.write("moderation.hide", { ...target, rule: "misleading", reason: "Golpe" });
    // The purge must have reached the cache before the next decision.
    await vi.waitFor(() => expect(running).toHaveLength(remaining));
    return { purge: background[purge] };
  };
  const first = await hide();
  await admin.write("moderation.restore", { ...target, reason: "Engano" });
  clock += 1000;
  const second = await hide();
  const pending = async () => ((await persistence.read("profile", "profile"))?.body.moderation as { photoPurge?: unknown }).photoPurge;
  purges[0]!.resolve([]);
  await first.purge;
  expect(await pending()).toEqual({ startedAt: now + 1000 });
  purges[1]!.resolve([]);
  await second.purge;
  expect(await pending()).toBeUndefined();
});

test("hiding and deleting answer before a slow notice, whose failure is still recorded", async () => {
  await save(profile(), { ...ad("own"), body: { ...ad("own").body, advertiserProfileId: "profile", text: "Texto", categoryId: "category", subcategoryId: "subcategory", images: [] } });
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  const delivery = Promise.withResolvers<void>();
  const background: Promise<unknown>[] = [];
  const admin = createClassifiedsCapabilities({ persistence, actor: adminActor, correlationId: "slow-notice", moderationReleased: async () => true, now: () => now, publicOrigin: "https://tudomacae.test", waitUntil: work => void background.push(work),
    sendMail: () => delivery.promise, moderationAccounts: { find: async () => new Map([["owner", { email: "dono@example.com" }]]), roleChanges: { read: async () => ({ items: [], more: false }) } } });
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    await admin.write("ads.delete", { id: "own", reason: "Golpe" });
    await admin.write("moderation.hide", { kind: "business", id: "profile", rule: "misleading", reason: "Golpe" });
    delivery.reject(new TypeError("Mail unavailable"));
    await Promise.all(background);
    expect(warn.mock.calls.map(([line]) => JSON.parse(String(line)) as unknown)).toContainEqual(expect.objectContaining({ event: "moderation_notice_failed", causeCode: "TypeError" }));
  }
  finally {
    warn.mockRestore();
  }
  expect(await admin.read("moderation.history", {})).toEqual({ items: expect.arrayContaining([
    expect.objectContaining({ operation: "delete_ad", noticeFailed: true }), expect.objectContaining({ operation: "hide", noticeFailed: true }),
  ]) });
});

test("a deletion records and sends its notice from one release decision", async () => {
  await save(profile());
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  const mails: string[] = [];
  const decisions = [false, true];
  const admin = createClassifiedsCapabilities({ persistence, actor: adminActor, correlationId: "deletion", moderationReleased: async () => decisions.shift() ?? true, now: () => now, publicOrigin: "https://tudomacae.test",
    sendMail: async ({ to }) => void mails.push(to), moderationAccounts: { find: async () => new Map([["owner", { email: "dono@example.com" }]]), roleChanges: { read: async () => ({ items: [], more: false }) } } });
  const preview = await admin.read("profiles.identity.preview", { id: "profile" }) as { confirmationToken: string; title: string };
  await admin.write("profiles.identity.delete", { id: "profile", confirmationToken: preview.confirmationToken, confirmedTitle: preview.title, reason: "Golpe", idempotencyKey: "delete" });
  const { items: [deletion] } = await admin.read("moderation.history", {}) as { items: { ownerNotified?: boolean }[] };
  expect([mails, deletion?.ownerNotified]).toEqual([[], undefined]);
});

test.each([["error code", async () => ({ value: false, errorCode: "PROVIDER_NOT_READY" }), "PROVIDER_NOT_READY"], ["exception", async () => Promise.reject(new TypeError("down")), "TypeError"]])("a Flagship %s closes moderation and is reported", async (_failure, getBooleanDetails, causeCode) => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    expect(await contentModerationReleased({ FLAGS: { getBooleanDetails }, WORKERS_ENVIRONMENT: "test" }, "request")).toBe(false);
    expect(warn.mock.calls.map(([line]) => JSON.parse(String(line)) as unknown)).toEqual([expect.objectContaining({ event: "feature_flag_evaluation_failed", flagKey: "content-moderation", environment: "test", correlationId: "request", causeCode })]);
  }
  finally {
    warn.mockRestore();
  }
});

test("a failed notice leaves the decision in place and reaches the next daily digest", async () => {
  await save(profile());
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  const admin = createClassifiedsCapabilities({ persistence, actor: adminActor, correlationId: "notice", moderationReleased: async () => true, now: () => now, publicOrigin: "https://tudomacae.test",
    sendMail: async () => { throw new Error("Mail unavailable"); }, moderationAccounts: { find: async () => new Map([["owner", { email: "dono@example.com" }]]), roleChanges: { read: async () => ({ items: [], more: false }) } } });
  await admin.write("moderation.hide", { kind: "business", id: "profile", rule: "misleading", reason: "Golpe" });
  expect((await persistence.read("profile", "profile"))?.body.moderation).toEqual({ hiddenAt: now, rule: "misleading", reason: "Golpe" });
  const { noticeFailures } = await createClassifiedsAdministratorDigestStore(persistence).readSince(now - 1);
  expect(noticeFailures).toEqual([{ moderated: { kind: "business", title: "Negócio" }, audience: "owner", at: now }]);
  const { text } = administratorDigestMail("admin@example.com", { businesses: [], ads: [], noticeFailures, openReports: [] }, "https://tudomacae.test");
  expect(text).toContain("O aviso da decisão sobre Negócio não chegou ao dono.\n  https://tudomacae.test/admin/historico");
  expect(text).not.toContain("dono@example.com");
  const preview = await admin.read("profiles.identity.preview", { id: "profile" }) as { confirmationToken: string; title: string };
  await admin.write("profiles.identity.delete", { id: "profile", confirmationToken: preview.confirmationToken, confirmedTitle: preview.title, reason: "Golpe", idempotencyKey: "delete" });
  expect(await admin.read("moderation.history", {})).toEqual({ items: expect.arrayContaining([
    expect.objectContaining({ operation: "delete_profile", ownerNotified: true, noticeFailed: true }), expect.objectContaining({ operation: "hide", ownerNotified: true, noticeFailed: true }),
  ]) });
});
