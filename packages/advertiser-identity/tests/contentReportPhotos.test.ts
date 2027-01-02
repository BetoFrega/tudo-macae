import { expect, test, vi } from "vitest";
import { createContentReports } from "../contentReport";
import { createDuePhotoRemoval, createPhotoRestoration } from "../contentReportPhotos";
import { admin } from "./moderationFixture";
import { ad, contentReportFixture, minute, reader } from "./contentReportFixture";

const [first, second, third] = ["1", "2", "3"].map(digit => `00000000-0000-4000-8000-00000000000${digit}`) as [string, string, string];
const intimate = { ...ad, submissionId: first, category: "intimate", text: "Sou eu na foto", name: "Ana", photos: ["front"] };

function setup() {
  const fixture = contentReportFixture();
  const { state, dependencies } = fixture;
  return {
    ...fixture, reports: createContentReports(dependencies), removeDue: createDuePhotoRemoval(dependencies),
    restore: createPhotoRestoration(dependencies), wait: (minutes: number) => state.at += minutes * minute,
  };
}

test("only the marked photos leave, 1h45 after an identified intimate report nobody decided (TDM-020 v3)", async () => {
  const { state, reports, removeDue, wait } = setup();
  await reports.submitIdentified(reader, intimate);
  wait(104);
  expect(await removeDue()).toBe(0);
  wait(1);
  expect(await removeDue()).toBe(1);
  expect([state.withheld, state.purged]).toEqual([["front"], ["front"]]);
  expect(state.audits).toMatchObject([{ operation: "hide_photos", actorId: "content-report", photos: ["front"] }]);
  expect(await removeDue()).toBe(0);
  expect(state.audits).toHaveLength(1);
});

test("who published hears that the photos left without waiting for the decision, and nothing about who reported (TDM-053 v2, TDM-023 v1)", async () => {
  const { state, reports, removeDue, wait } = setup();
  await reports.submitIdentified(reader, intimate);
  wait(105);
  await removeDue();
  expect(state.ownerNotices).toEqual([{ ...ad, audience: "owner", event: "photos_removed", ownerId: "owner", title: "Bicicleta", reason: "Retiramos por precaução enquanto a nossa equipe analisa um aviso sobre as fotos.", auditId: "audit-1" }]);
});

test("an anonymous report, another category or a decided report removes nothing on its own (TDM-019 v1, TDM-020 v3)", async () => {
  const { state, reports, removeDue, wait } = setup();
  await reports.submitAnonymous(intimate);
  await reports.submitIdentified(reader, { ...intimate, submissionId: second, category: "child_safety" });
  await reports.submitIdentified(reader, { ...intimate, submissionId: third });
  await reports.close(admin, { ...ad, reports: [first, second, third], state: "visible", reason: "Conferimos" });
  wait(200);
  expect(await removeDue()).toBe(0);
  expect(state.withheld).toEqual([]);
});

test.each(["kept", "restored"])("a photo that an administrator %s stays when the same account reports it again; another one leaves (TDM-021 v3)", async (decision) => {
  const { state, reports, removeDue, restore, wait } = setup();
  await reports.submitIdentified(reader, intimate);
  if (decision === "kept") await reports.close(admin, { ...ad, reports: [first], state: "visible", reason: "Conferimos" });
  else {
    wait(105);
    await removeDue();
    await restore(admin, { ...ad, photos: ["front"], reason: "Conferimos" });
    await reports.close(admin, { ...ad, reports: [first], state: "visible", reason: "Conferimos" });
  }
  expect(await reports.submitIdentified(reader, { ...intimate, submissionId: second })).toEqual({ scheduled: false, staying: [1] });
  wait(105);
  expect(await removeDue()).toBe(0);
  expect(await reports.submitIdentified(reader, { ...intimate, submissionId: third, photos: ["front", "back"] })).toEqual({ scheduled: true, staying: [1] });
  wait(105);
  await removeDue();
  expect(state.withheld).toEqual(["back"]);
});

test("another account's report still takes the kept photo off (TDM-021 v3)", async () => {
  const { state, reports, removeDue, wait } = setup();
  await reports.submitIdentified(reader, intimate);
  await reports.close(admin, { ...ad, reports: [first], state: "visible", reason: "Conferimos" });
  await reports.submitIdentified({ ...reader, uid: "other" }, { ...intimate, submissionId: second });
  wait(105);
  await removeDue();
  expect(state.withheld).toEqual(["front"]);
});

test("repeated reports of photos already off cost one read per run, and still count when the photo returns (TDM-021 v3)", async () => {
  const { state, dependencies, reports, removeDue, wait } = setup();
  for (const [submissionId, uid] of [[first, "reader"], [second, "other"], [third, "third"]] as const) await reports.submitIdentified({ ...reader, uid }, { ...intimate, submissionId });
  wait(105);
  await removeDue();
  const withhold = vi.spyOn(dependencies.store, "withhold");
  const withheld = vi.spyOn(dependencies.store, "withheld");
  expect(await removeDue()).toBe(0);
  expect([withhold.mock.calls.length, withheld.mock.calls.length]).toEqual([0, 1]);
  await reports.close(admin, { ...ad, reports: [first], state: "visible", reason: "Conferimos" });
  await removeDue();
  expect(state.withheld).toEqual(["front"]);
});

test("a photo the CDN still serves is purged again by the next run, without repeating the notice", async () => {
  const { state, reports, removeDue, wait } = setup();
  await reports.submitIdentified(reader, intimate);
  state.causes = ["timeout"];
  wait(105);
  await expect(removeDue()).rejects.toMatchObject({ name: "PhotoPurgeFailed" });
  state.causes = [];
  expect(await removeDue()).toBe(1);
  expect([state.purged, state.ownerNotices.length, state.audits.length]).toEqual([["front", "front"], 1, 1]);
});

test("only an administrator puts photos back, writing why, and the owner hears it", async () => {
  const { state, reports, removeDue, restore, wait } = setup();
  await reports.submitIdentified(reader, intimate);
  wait(105);
  await removeDue();
  const back = { ...ad, photos: ["front"], reason: "Não é a pessoa" };
  await expect(restore({ uid: "reader", admin: false }, back)).rejects.toMatchObject({ code: "forbidden" });
  await restore(admin, back);
  expect([state.withheld, state.ownerNotices[1]]).toMatchObject([[], { event: "photos_restored", reason: "Não é a pessoa" }]);
  await expect(restore(admin, back)).rejects.toMatchObject({ code: "changed" });
});
