import { expect, test, vi } from "vitest";
import { createClassifiedsPersistence, createClassifiedsCapabilities } from "../classifieds";
import { administratorDigestMail } from "../lib/administratorDigestMail";
import { contentModerationReleased } from "../lib/contentModerationRelease";
import { createClassifiedsAdministratorDigestStore } from "../lib/db/classifiedsAdministratorDigest";
import { ad, adminActor, classifiedsDatabase, now, profile, save } from "./classifiedsRuntimeHarness";

test("hiding clears the cached photos of the Negócio and its ads, and a failed purge keeps the hide", async () => {
  const image = (path: string, pending = false) => ({ id: path, path, order: 0, ...(pending ? { pending } : {}) });
  const pictured = (id: string) => ({ ...ad(id), body: { ...ad(id).body, advertiserProfileId: "profile", text: "Texto", categoryId: "category", subcategoryId: "subcategory", images: [image(`ad-images/${id}/a.webp`), image(`ad-images/${id}/b.webp`, true)] } });
  await save({ ...profile(), body: { ...profile().body, photoPath: "profile-photos/profile/p.webp" } }, pictured("live"), pictured("own"));
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  const purged: string[][] = [];
  const admin = createClassifiedsCapabilities({ persistence, actor: adminActor, correlationId: "purge", moderationReleased: async () => true, now: () => now, purgeCachedPhotos: async (photos) => {
    purged.push(photos.map(photo => photo.path).sort());
    return ["worker_authorization"];
  } });
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    await admin.write("moderation.hide", { kind: "ad", id: "own", rule: "misleading", reason: "Golpe" });
    expect(await admin.write("moderation.hide", { kind: "business", id: "profile", rule: "misleading", reason: "Golpe" })).toMatchObject({ hidden: true });
    expect(warn.mock.calls.map(([line]) => JSON.parse(String(line)) as unknown)).toContainEqual(expect.objectContaining({ event: "moderation_photo_purge_failed", targetId: "own", causeCode: "worker_authorization" }));
  }
  finally {
    warn.mockRestore();
  }
  expect(purged).toEqual([["ad-images/own/a.webp"], ["ad-images/live/a.webp", "ad-images/own/a.webp", "profile-photos/profile/p.webp"]]);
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
