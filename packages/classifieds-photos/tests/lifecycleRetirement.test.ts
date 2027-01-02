import { expect, test } from "vitest";
import { photoLeaseMs, PhotoError } from "../index";
import { fixture, actor, upload } from "./fixture";

test("retirement denies reads before purge completes and rejects a delayed upload", async () => {
  const f = fixture();
  f.owner("ad");
  const request = upload();
  const record = await f.lifecycle.upload(actor, request);
  await f.lifecycle.remove(actor, record.path);
  expect(await f.lifecycle.read(record.path, actor)).toBeNull();
  f.dependencies.purge.verify = async () => ({ success: false, failures: [{ layer: "visibility", cause: "verification" }] });
  expect(await f.lifecycle.sweep()).toMatchObject({ pending: 1, completed: 0 });
  expect(f.markers.has(record.path)).toBe(true);
  await expect(f.dependencies.objects.create(record, request.bytes)).rejects.toBeInstanceOf(PhotoError);
  f.dependencies.purge.verify = async () => ({ success: true });
  f.advance(60_000);
  expect(await f.lifecycle.sweep()).toMatchObject({ completed: 1 });
  expect(await f.lifecycle.revoked(record.path)).toBe(true);
});
test("active unlinked profile reservation blocks retirement, while expiry safely clears it", async () => {
  const f = fixture();
  f.owner("profile");
  const request = upload("profile");
  const record = await f.lifecycle.reserve(actor, request);
  expect(await f.lifecycle.retireUnlinked(record.path)).toBe("reserved");
  expect(await f.lifecycle.sweep()).toMatchObject({ completed: 0 });
  f.advance(photoLeaseMs);
  expect(await f.lifecycle.sweep()).toMatchObject({ completed: 1 });
  expect(f.owners.get("profile:profile")!.reservations).toEqual([]);
  await expect(f.lifecycle.upload(actor, request)).rejects.toMatchObject({ code: "retired" });
});
test("profile replacement retires only the previous own photo and leaves a durable purge intent", async () => {
  const f = fixture();
  f.owner("profile");
  const first = await f.lifecycle.upload(actor, upload("profile"));
  const second = await f.lifecycle.upload(actor, { ...upload("profile"), expectedRevision: 3 });
  expect(f.owners.get("profile:profile")!.photoPath).toBe(second.path);
  expect(f.records.get(first.path)!.status).toBe("retiring");
  expect(await f.lifecycle.sweep()).toMatchObject({ completed: 1 });
  expect(await f.lifecycle.read(second.path)).toMatchObject({ mimeType: "image/png" });
});
test("removing a middle photo and replacing it retains contiguous order", async () => {
  const f = fixture();
  f.owner("ad");
  const first = await f.lifecycle.upload(actor, upload());
  const second = await f.lifecycle.upload(actor, { ...upload(), expectedRevision: 3 });
  const third = await f.lifecycle.upload(actor, { ...upload(), expectedRevision: 5 });
  await f.lifecycle.remove(actor, second.path);
  const replacement = await f.lifecycle.upload(actor, { ...upload(), expectedRevision: 8 });
  expect((await f.lifecycle.publication(actor, "ad")).images.map(image => [image.id, image.order])).toEqual([[first.id, 0], [third.id, 1], [replacement.id, 2]]);
});
test("a replacement preserves unmanaged and foreign-owned previous photos", async () => {
  const f = fixture();
  const owner = f.owner("profile");
  owner.photoPath = "shared/photo.png";
  await expect(f.lifecycle.upload(actor, upload("profile"))).resolves.toMatchObject({ status: "linked" });
  f.owner("profile", "other");
  const other = await f.lifecycle.upload(actor, { ...upload("profile"), ownerId: "other" });
  f.owners.set("profile:profile", { ...f.owners.get("profile:profile")!, photoPath: other.path });
  await expect(f.lifecycle.upload(actor, { ...upload("profile"), expectedRevision: 3 })).resolves.toMatchObject({ status: "linked" });
  expect(f.records.get(other.path)?.status).toBe("linked");
});
test.each(["negócio 1", "x".repeat(200)])("an Ad id that is long or not ASCII still receives photos (%s)", async (id) => {
  const f = fixture();
  f.owner("ad", id);
  const uploaded = await f.lifecycle.upload(actor, { ...upload(), ownerId: id });
  expect(await f.lifecycle.read(uploaded.path, actor)).toMatchObject({ mimeType: "image/png" });
});
test("a 212-character Profile identifier remains valid for a new photo", async () => {
  const f = fixture();
  const id = `publication-${"x".repeat(200)}`;
  f.owner("profile", id);
  await expect(f.lifecycle.upload(actor, { ...upload("profile"), ownerId: id })).resolves.toMatchObject({ status: "linked" });
});
test("a profile edit between reserve and finalize prevents stale replacement", async () => {
  const f = fixture();
  f.owner("profile");
  const request = upload("profile");
  await f.lifecycle.reserve(actor, request);
  f.owners.set("profile:profile", { ...f.owners.get("profile:profile")!, revision: 3 });
  await expect(f.lifecycle.upload(actor, request)).rejects.toMatchObject({ code: "conflict" });
  expect(f.owners.get("profile:profile")!.photoPath).toBeUndefined();
});
test("a deletion intent cannot remove a linked photo and completes only after retirement", async () => {
  const f = fixture();
  f.owner("ad");
  const photo = await f.lifecycle.upload(actor, upload());
  f.jobs.push({ kind: "adCleanup", id: "delete", path: photo.path });
  await f.lifecycle.sweep();
  expect(f.bytes.has(photo.path)).toBe(true);
  f.owners.delete("ad:ad");
  expect(await f.lifecycle.sweep()).toMatchObject({ completed: 1 });
  expect(f.jobs).toEqual([]);
});
test("confirmed missing bytes are unavailable, and a revocation during read hides the response", async () => {
  const f = fixture();
  f.owner("profile");
  const photo = await f.lifecycle.upload(actor, upload("profile"));
  const read = f.dependencies.objects.read;
  f.dependencies.objects.read = async () => null;
  await expect(f.lifecycle.read(photo.path)).rejects.toMatchObject({ code: "unavailable" });
  f.dependencies.objects.read = async (record) => {
    const value = await read(record);
    await f.lifecycle.remove(actor, record.path);
    return value;
  };
  expect(await f.lifecycle.read(photo.path)).toBeNull();
});
test("a preserved photo leaves every reader at once, and its bytes go only after the hold ends", async () => {
  const f = fixture();
  f.owner("ad");
  const photo = await f.lifecycle.upload(actor, upload());
  f.preserved.add(photo.path);
  f.jobs.push({ kind: "adCleanup", id: "delete", path: photo.path });
  f.owners.delete("ad:ad");
  expect(await f.lifecycle.sweep()).toMatchObject({ completed: 0 });
  expect(await f.lifecycle.read(photo.path)).toBeNull();
  expect(f.bytes.has(photo.path)).toBe(true);
  const attempts = f.records.get(photo.path)!.attempts;
  f.advance(60 * 60_000);
  await f.lifecycle.sweep();
  expect(f.records.get(photo.path)!.attempts).toBe(attempts);
  f.preserved.clear();
  f.advance(24 * 60 * 60_000);
  expect(await f.lifecycle.sweep()).toMatchObject({ completed: 1 });
  expect(f.bytes.has(photo.path)).toBe(false);
});
test("the deletion request of a preserved photo comes back with the photo's own retry, a day later", async () => {
  const f = fixture();
  f.owner("ad");
  const photo = await f.lifecycle.upload(actor, upload());
  const deferred: number[] = [];
  f.dependencies.store.deferDeletion = async (_kind, _id, retryAt) => void deferred.push(retryAt - f.dependencies.now());
  f.jobs.push({ kind: "adCleanup", id: "delete", path: photo.path });
  f.owners.delete("ad:ad");
  f.preserved.add(photo.path);
  await f.lifecycle.sweep();
  f.preserved.clear();
  await f.lifecycle.sweep();
  expect(deferred).toEqual([24 * 60 * 60_000, photoLeaseMs]);
});
test("one read tells which of the deletion requests name preserved photos", async () => {
  const f = fixture();
  const lookups: string[][] = [];
  const deferred: [string, number][] = [];
  f.dependencies.store.preserved = async (paths) => {
    lookups.push(paths);
    return new Set(["ads/kept.png"]);
  };
  f.dependencies.store.deferDeletion = async (_kind, id, retryAt) => void deferred.push([id, retryAt - f.dependencies.now()]);
  f.jobs.push({ kind: "adCleanup", id: "kept", path: "ads/kept.png" }, { kind: "adCleanup", id: "gone", path: "ads/gone.png" });
  await f.lifecycle.sweep();
  expect(lookups).toEqual([["ads/kept.png", "ads/gone.png"]]);
  expect(deferred).toEqual([["kept", 24 * 60 * 60_000], ["gone", photoLeaseMs]]);
});
