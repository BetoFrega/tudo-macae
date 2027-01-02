import { expect, test } from "vitest";
import { compose, content, type Queue } from "./contentReportHarness";
import { profile, category, subcategory, save, now } from "./classifiedsRuntimeHarness";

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
