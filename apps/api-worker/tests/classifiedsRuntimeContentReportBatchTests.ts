import { expect, test } from "vitest";
import { compose, content, type Queue } from "./contentReportHarness";
import { profile, category, subcategory, save, now, classifiedsDatabase } from "./classifiedsRuntimeHarness";
import { createClassifiedsOfferNoticeStore } from "../lib/db/classifiedsOfferNotices";

const photo = (index: number) => `ad-images/ad-${index}/photo.webp`;
/** More records than one commit writes. */
const photos = Array.from({ length: 18 }, (_, index) => photo(index));
const ad = (index: number) => ({ kind: "ad", id: `ad-${index}`, body: { userId: "owner", advertiserProfileId: "profile", title: `Anúncio ${index}`, text: "Descrição do anúncio.", slug: `anuncio-${index}`, categoryId: "category", subcategoryId: "subcategory", status: "active", createdAt: now, images: [{ id: "photo", path: photo(index), order: 0 }] } });
const report = (category: string, marked: string[]) => ({ submissionId: crypto.randomUUID(), ...content, category, name: "Ana", text: "Sou eu na foto", photos: marked });
const closeAll = (queue: Queue, removePhotos: string[]) => ({ ...content, state: "visible", reports: queue[0]!.reports.map(({ id }) => id), reason: "Conferido", removePhotos });

async function business(count: number, gates?: Parameters<typeof compose>[0]) {
  await save(profile(), category("category"), subcategory);
  for (let start = 0; start < count; start += 9) await save(...photos.slice(start, Math.min(start + 9, count)).map((_, index) => ad(start + index)));
  return compose(gates);
}

test("photos of more records than one commit writes all leave in 1h45, and the decision and the restoration cover them all (TDM-020 v3)", async () => {
  const { reader, admin, runAfter } = await business(18);
  await reader.write("reports.submitIdentified", report("intimate", photos));
  expect(await runAfter(105)).toBe(18);
  expect(await admin.read("reports.withheld", content)).toHaveLength(18);

  await admin.write("reports.close", closeAll(await admin.read("reports.open", null) as Queue, []));
  expect(await admin.read("reports.withheld", content)).toEqual([]);

  await reader.write("reports.submitIdentified", report("fraud", []));
  await admin.write("reports.close", closeAll(await admin.read("reports.open", null) as Queue, photos));
  expect(await admin.read("reports.withheld", content)).toHaveLength(18);

  await admin.write("reports.restorePhotos", { ...content, photos, reason: "Era outra pessoa" });
  expect(await admin.read("reports.withheld", content)).toEqual([]);
});

test("a photo that an administrator keeps while the scheduled run is under way stays on the site (TDM-021 v3)", async () => {
  const { reader, admin, runAfter, persistence } = await business(1);
  await reader.write("reports.submitIdentified", report("intimate", [photo(0)]));
  await reader.write("reports.submitIdentified", report("intimate", [photo(0)]));
  const [group] = await admin.read("reports.open", null) as Queue;
  const transact = persistence.transact.bind(persistence);
  persistence.transact = async (...commit) => {
    persistence.transact = transact;
    await admin.write("reports.close", { ...closeAll([group!], []), reports: [group!.reports[1]!.id] });
    return transact(...commit);
  };
  expect(await runAfter(105)).toBe(0);
  expect(await admin.read("reports.withheld", content)).toEqual([]);
});

test("a photo that left on its own returns when reports decided in separate commits keep it (TDM-021 v3)", async () => {
  const { reader, admin, runAfter } = await business(1);
  await reader.write("reports.submitIdentified", report("child_safety", []));
  await reader.write("reports.submitIdentified", report("intimate", [photo(0)]));
  await runAfter(105);
  await admin.write("reports.close", closeAll(await admin.read("reports.open", null) as Queue, []));
  expect(await admin.read("reports.withheld", content)).toEqual([]);
});

test("a commit that loses to another write is redone whole (TDM-020 v3)", async () => {
  const { reader, admin, persistence } = await business(18);
  await reader.write("reports.submitIdentified", report("fraud", []));
  const queue = await admin.read("reports.open", null) as Queue;
  const transact = persistence.transact.bind(persistence);
  let raced = false;
  persistence.transact = (intent, decide) => transact(intent, async (tx) => {
    const value = await decide(tx);
    if (!raced) {
      raced = true;
      await save(...photos.map((_, index) => ad(index)).slice(0, 9));
    }
    return value;
  });
  await admin.write("reports.close", closeAll(queue, photos));
  expect(await admin.read("reports.withheld", content)).toHaveLength(18);
});

test("a photo restored long ago stays judged however many restorations came after (TDM-021 v3)", async () => {
  const { reader, admin, runAfter } = await business(1);
  const restoration = (id: string, restored: string) => ({ kind: "audit", namespace: "content_moderation", id, body: { operation: "restore_photos", targetKind: "business", targetId: "profile", photos: [restored], createdAt: now + 1 } });
  await reader.write("reports.submitIdentified", report("intimate", [photo(0)]));
  // More than the 32 pages of 25 that one commit may read.
  const later = Array.from({ length: 801 }, (_, index) => restoration(`a-${String(index).padStart(3, "0")}`, "another"));
  for (let start = 0; start < later.length; start += 9) await save(...later.slice(start, start + 9));
  await save(restoration("z", photo(0)));
  expect(await runAfter(105)).toBe(0);
  expect(await admin.read("reports.withheld", content)).toEqual([]);
});

test("a photo that a decision removed and the CDN still serves is purged again by the scheduled run (TDM-020 v3)", async () => {
  const purged: string[][] = [];
  let failing = true;
  const { reader, admin, runAfter } = await business(1, { reportsReleased: async () => true, admitReport: async () => true, purgeCachedPhotos: async (paths) => {
    purged.push(paths);
    return failing ? ["cdn"] : [];
  } });
  await reader.write("reports.submitIdentified", report("fraud", []));
  await admin.write("reports.close", closeAll(await admin.read("reports.open", null) as Queue, [photo(0)]));
  failing = false;
  await runAfter(5);
  await runAfter(10);
  expect(purged).toEqual([[photo(0)], [photo(0)]]);
});

test("a photo that an administrator kept or restored stays judged when the same account reports the ad and then the Negócio (TDM-021 v3)", async () => {
  const { reader, admin, runAfter } = await business(1);
  const onAd = { kind: "ad" as const, id: "ad-0" };
  await reader.write("reports.submitIdentified", { ...report("intimate", [photo(0)]), ...onAd });
  await runAfter(105);
  await admin.write("reports.restorePhotos", { ...content, photos: [photo(0)], reason: "Era outra pessoa" });
  await reader.write("reports.submitIdentified", { ...report("intimate", [photo(0)]), ...onAd });
  await reader.write("reports.submitIdentified", report("intimate", [photo(0)]));
  expect(await runAfter(105)).toBe(0);
  expect(await admin.read("reports.withheld", content)).toEqual([]);
});

test("the restricted copy stays when a photo left the site after the child safety report (TDM-049 v1)", async () => {
  const { reader, admin, runAfter, persistence } = await business(1);
  const child = report("child_safety", []);
  await reader.write("reports.submitIdentified", child);
  await reader.write("reports.submitIdentified", report("intimate", [photo(0)]));
  await runAfter(105);
  await admin.write("reports.close", { ...content, state: "visible", reports: [child.submissionId], reason: "Sem indício" });
  expect(await persistence.read("audit", child.submissionId, "content_preserved")).not.toBeNull();
});

test("the advertiser photo that an ad shows can be marked in a report of the ad, and leaves in 1h45 (TDM-020 v3)", async () => {
  const { visitor, reader, admin, runAfter } = await business(1);
  const onAd = { kind: "ad" as const, id: "ad-0" };
  const advertiser = "profile-photos/profile/photo.jpg";
  expect(await visitor.read("reports.photos", onAd)).toEqual([photo(0), advertiser]);

  await reader.write("reports.submitIdentified", { ...report("intimate", [advertiser]), ...onAd });
  expect(await runAfter(105)).toBe(1);
  expect(await admin.read("reports.withheld", onAd)).toEqual([advertiser]);
  expect(await visitor.read("reports.photos", onAd)).toEqual([photo(0)]);

  await admin.write("reports.restorePhotos", { ...onAd, photos: [advertiser], reason: "Era outra pessoa" });
  expect(await admin.read("reports.withheld", content)).toEqual([]);
});

test("a report offers and accepts only photos that a page shows: none of a draft or a hidden ad (TDM-018 v1)", async () => {
  const { visitor, reader } = await business(1);
  const draft = { ...ad(1), body: { ...ad(1).body, publicationState: "pending" } };
  const hidden = { ...ad(2), body: { ...ad(2).body, moderation: { reason: "Oculto", rule: "illegal", hiddenAt: now } } };
  const paused = { ...ad(3), body: { ...ad(3).body, status: "paused" } };
  await save(draft, hidden, paused);
  expect(await visitor.read("reports.photos", content)).toEqual(["profile-photos/profile/photo.jpg", photo(0)]);
  expect(await visitor.read("reports.photos", { kind: "ad", id: "ad-2" })).toEqual([]);
  // The page of a paused ad answers to who has its address, with its report link.
  expect(await visitor.read("reports.photos", { kind: "ad", id: "ad-3" })).toEqual([photo(3), "profile-photos/profile/photo.jpg"]);
  for (const unseen of [photo(1), photo(2), photo(3)]) await expect(reader.write("reports.submitIdentified", report("intimate", [unseen]))).rejects.toThrow();
});

test("a content that cannot be read holds back no removal of another (TDM-020 v3)", async () => {
  const { reader, admin, runAfter, persistence } = await business(1);
  await reader.write("reports.submitIdentified", report("intimate", [photo(0)]));
  const broken = { targetKind: "business", targetId: "broken", title: "Outro", category: "fraud", text: "Golpe", createdAt: now };
  await save({ kind: "audit", namespace: "content_report", id: "other", body: broken });
  const read = persistence.read.bind(persistence);
  persistence.read = async (kind, id, namespace) => {
    if (id === "broken") throw new Error("unreadable");
    return read(kind, id, namespace);
  };
  expect(await runAfter(105)).toBe(1);
  expect(await admin.read("reports.withheld", content)).toEqual([photo(0)]);
});

test("a person who marks a photo already judged beside a new one hears which stays (TDM-021 v3)", async () => {
  const { reader, admin, runAfter, mails } = await business(2);
  await reader.write("reports.submitIdentified", report("intimate", [photo(0)]));
  await admin.write("reports.close", closeAll(await admin.read("reports.open", null) as Queue, []));
  mails.length = 0;
  expect(await reader.write("reports.submitIdentified", report("intimate", [photo(0), photo(1)]))).toEqual({ scheduled: true, staying: [2] });
  const received = mails.find(mail => mail.to === "leitora@example.com")!.text;
  expect(received).toContain("As outras fotos que você marcou saem do site em até 2 horas");
  expect(received).toContain(encodeURIComponent(photo(0)));
  expect(received).not.toContain(encodeURIComponent(photo(1)));
  expect(await runAfter(105)).toBe(1);
});

test("the notice to who favorited carries no photo that left the site (TDM-020 v3)", async () => {
  const { reader, runAfter, persistence } = await business(1);
  await reader.write("reports.submitIdentified", { ...report("intimate", [photo(0)]), kind: "ad", id: "ad-0" });
  await runAfter(105);
  const notices = createClassifiedsOfferNoticeStore({ persistence, database: await classifiedsDatabase(), accounts: async () => new Map() });
  expect(await notices.ad("ad-0")).not.toHaveProperty("photoPath", photo(0));
});

test("a marked photo leaves, and returns, after its ad moved to another Negócio (TDM-020 v3)", async () => {
  const { reader, admin, runAfter } = await business(1);
  await reader.write("reports.submitIdentified", report("intimate", [photo(0)]));
  const other = { ...profile(), id: "other" };
  await save(other, { ...ad(0), body: { ...ad(0).body, advertiserProfileId: "other" } });
  expect(await runAfter(105)).toBe(1);
  expect(await admin.read("reports.withheld", { kind: "ad", id: "ad-0" })).toEqual([photo(0)]);
  expect(await admin.read("reports.withheld", content)).toEqual([photo(0)]);
  await admin.write("reports.close", closeAll(await admin.read("reports.open", null) as Queue, []));
  expect(await admin.read("reports.withheld", { kind: "ad", id: "ad-0" })).toEqual([]);
});

test("the marked photo of who advertises leaves after the reported ad is deleted (TDM-020 v3)", async () => {
  const { reader, admin, runAfter, persistence, mails } = await business(1);
  const portrait = "profile-photos/profile/photo.jpg";
  await reader.write("reports.submitIdentified", { ...report("intimate", [portrait]), kind: "ad", id: "ad-0" });
  await persistence.transact(null, async (tx) => {
    await tx.read("ad", "ad-0");
    tx.remove("ad", "ad-0");
    return null;
  });
  mails.length = 0;
  expect(await runAfter(105)).toBe(1);
  expect(await admin.read("reports.withheld", content)).toEqual([portrait]);
  expect(mails.some(mail => mail.to === "dono@example.com")).toBe(true);
  // The administrator still sees the photo, and it stays off unless they put it back.
  const [group] = await admin.read("reports.open", null) as Queue;
  expect(group).toMatchObject({ state: "removed", withheld: [portrait], reports: [{ marked: [portrait] }] });
  await admin.write("reports.close", { kind: "ad", id: "ad-0", state: "removed", reports: group!.reports.map(({ id }) => id), reason: "Conferido", removePhotos: [portrait] });
  expect(await admin.read("reports.withheld", content)).toEqual([portrait]);
});

test("a photo kept after the reported ad is deleted stays, and who published hears it (TDM-021 v3)", async () => {
  const { reader, admin, runAfter, persistence, mails } = await business(2);
  const portrait = "profile-photos/profile/photo.jpg";
  await reader.write("reports.submitIdentified", { ...report("intimate", [portrait]), kind: "ad", id: "ad-0" });
  await runAfter(105);
  await persistence.transact(null, async (tx) => {
    await tx.read("ad", "ad-0");
    tx.remove("ad", "ad-0");
    return null;
  });
  const [group] = await admin.read("reports.open", null) as Queue;
  expect(group).toMatchObject({ state: "removed", canNotify: true });
  mails.length = 0;
  await admin.write("reports.close", { kind: "ad", id: "ad-0", state: "removed", reports: group!.reports.map(({ id }) => id), reason: "Conferido", removePhotos: [] });
  expect(mails.some(mail => mail.to === "dono@example.com")).toBe(true);
  expect(await reader.write("reports.submitIdentified", { ...report("intimate", [portrait]), kind: "ad", id: "ad-1" })).toMatchObject({ scheduled: false });
  expect(await runAfter(105)).toBe(0);
  expect(await admin.read("reports.withheld", content)).toEqual([]);
});

test("a decision that fails after its first commits still tells the owner when sent again (TDM-021 v3)", async () => {
  const { reader, admin, persistence, mails } = await business(14);
  // Each report takes room from the decision's commit, so these photos fit a first commit but not the last one.
  for (let index = 0; index < 10; index++) await reader.write("reports.submitIdentified", report("fraud", []));
  const decision = closeAll(await admin.read("reports.open", null) as Queue, photos.slice(0, 14));
  const transact = persistence.transact.bind(persistence);
  let commits = 0;
  persistence.transact = async (...commit) => {
    if (++commits === 2) throw new Error("lost");
    return transact(...commit);
  };
  await expect(admin.write("reports.close", decision)).rejects.toThrow();
  persistence.transact = transact;
  expect(await admin.read("reports.withheld", content)).toHaveLength(13);
  mails.length = 0;
  await admin.write("reports.close", decision);
  expect(mails.some(mail => mail.to === "dono@example.com")).toBe(true);
});

test("a marked photo that the owner deleted is not offered to the decision (TDM-021 v3)", async () => {
  const { reader, admin } = await business(2);
  await reader.write("reports.submitIdentified", report("intimate", [photo(0), photo(1)]));
  await save({ ...ad(0), body: { ...ad(0).body, images: [] } });
  const [group] = await admin.read("reports.open", null) as Queue;
  expect(group).toMatchObject({ reports: [{ marked: [photo(1)] }] });
  await admin.write("reports.close", closeAll([group!], [photo(1)]));
  expect(await admin.read("reports.withheld", content)).toEqual([photo(1)]);
});
