import { expect, test } from "vitest";
import { compose, content, type Queue } from "./contentReportHarness";
import { profile, category, subcategory, save, now } from "./classifiedsRuntimeHarness";

const photo = (index: number) => `ad-images/ad-${index}/photo.webp`;
/** More records than one commit writes. */
const photos = Array.from({ length: 18 }, (_, index) => photo(index));
const ad = (index: number) => ({ kind: "ad", id: `ad-${index}`, body: { userId: "owner", advertiserProfileId: "profile", title: `Anúncio ${index}`, text: "Descrição do anúncio.", slug: `anuncio-${index}`, categoryId: "category", subcategoryId: "subcategory", status: "active", createdAt: now, images: [{ id: "photo", path: photo(index), order: 0 }] } });
const report = (category: string, marked: string[]) => ({ submissionId: crypto.randomUUID(), ...content, category, name: "Ana", text: "Sou eu na foto", photos: marked });
const closeAll = (queue: Queue, removePhotos: string[]) => ({ ...content, state: "visible", reports: queue[0]!.reports.map(({ id }) => id), reason: "Conferido", removePhotos });

async function business(count: number) {
  await save(profile(), category("category"), subcategory);
  for (let start = 0; start < count; start += 9) await save(...photos.slice(start, Math.min(start + 9, count)).map((_, index) => ad(start + index)));
  return compose();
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
