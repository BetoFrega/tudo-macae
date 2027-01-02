import { expect, test } from "vitest";
import { createContentReports } from "../contentReport";
import { admin } from "./moderationFixture";
import { ad, contentReportFixture, reader } from "./contentReportFixture";

const [first, second, third] = ["1", "2", "3"].map(digit => `00000000-0000-4000-8000-00000000000${digit}`) as [string, string, string];
const fraud = { ...ad, submissionId: first, category: "fraud", text: " Pediu depósito antes " };
const intimate = { ...ad, submissionId: second, category: "intimate", text: "Sou eu na foto", name: "Ana", photos: ["front"] };
const close = (reports: string[], more: object = {}) => ({ ...ad, reports, state: "visible", reason: "Conferimos", ...more });

test("anyone reports without an account, and an anonymous report keeps nothing about its author (TDM-018 v1, TDM-054 v1)", async () => {
  const { state, dependencies } = contentReportFixture();
  await createContentReports(dependencies).submitAnonymous(fraud);
  expect(state.reports).toEqual([{ id: first, targetKind: "ad", targetId: "bike", title: "Bicicleta", category: "fraud", text: "Pediu depósito antes", createdAt: 1 }]);
  expect(state.notices).toEqual([{ ...ad, title: "Bicicleta", event: "urgent", category: "fraud", scheduled: false }]);
});

test("only reports without an account spend the network's limit (TDM-038 v1)", async () => {
  const { state, dependencies } = contentReportFixture();
  const reports = createContentReports(dependencies);
  await reports.submitIdentified(reader, intimate);
  expect(state.admissions).toBe(0);
  await expect(createContentReports({ ...dependencies, admit: async () => false }).submitAnonymous(fraud)).rejects.toMatchObject({ code: "limit" });
});

test("an ordinary report waits for the digest (TDM-040 v1)", async () => {
  const { state, dependencies } = contentReportFixture();
  await createContentReports(dependencies).submitAnonymous({ ...fraud, category: "spam" });
  expect(state.notices).toEqual([]);
});

test("a report takes nothing off the site when it arrives (TDM-019 v1)", async () => {
  const { state, dependencies } = contentReportFixture();
  const reports = createContentReports(dependencies);
  await reports.submitAnonymous({ ...intimate, submissionId: first });
  expect(await reports.submitIdentified(reader, intimate)).toEqual({ scheduled: true });
  expect([state.withheld, state.audits]).toEqual([[], []]);
  expect(state.notices).toMatchObject([{ event: "urgent", scheduled: false }, { event: "urgent", scheduled: true }, { event: "received", scheduled: true }]);
});

test("an identified intimate report names the photos, which must be of the content (TDM-020 v3)", async () => {
  const { state, dependencies } = contentReportFixture();
  const reports = createContentReports(dependencies);
  await expect(reports.submitIdentified(reader, { ...intimate, photos: [] })).rejects.toMatchObject({ code: "unmarked" });
  await expect(reports.submitIdentified(reader, { ...intimate, photos: ["other"] })).rejects.toMatchObject({ code: "changed" });
  expect(state.reports).toEqual([]);
  state.photos = [];
  expect(await reports.submitIdentified(reader, { ...intimate, photos: [] })).toEqual({ scheduled: false });
});

test("identification needs a confirmed e-mail (TDM-035 v1)", async () => {
  const { dependencies } = contentReportFixture();
  await expect(createContentReports(dependencies).submitIdentified({ uid: "reader", emailVerified: false }, intimate)).rejects.toMatchObject({ code: "unverified" });
});

test("refuses a closed release and content nobody can see", async () => {
  const { state, dependencies } = contentReportFixture();
  await expect(createContentReports({ ...dependencies, released: async () => false }).submitAnonymous(fraud)).rejects.toMatchObject({ code: "unavailable" });
  const hide = { hiddenAt: 1, rule: "adult" as const, reason: "x" };
  for (const target of [null, { ...state.target!, personal: true }, { ...state.target!, moderation: hide }, { ...state.target!, businessModeration: hide }, { ...state.target!, trashed: true as const }]) {
    state.target = target;
    await expect(createContentReports(dependencies).submitAnonymous(fraud)).rejects.toMatchObject({ code: "not-found" });
  }
  expect([state.reports, state.notices]).toEqual([[], []]);
});

test("only an administrator decides, writing why, and each identified person hears it (TDM-022 v1, TDM-024 v1)", async () => {
  const { state, dependencies } = contentReportFixture();
  const reports = createContentReports(dependencies);
  await reports.submitAnonymous(fraud);
  await reports.submitIdentified(reader, { ...intimate, category: "child_safety" });
  await expect(reports.close({ uid: "reader", admin: false }, close([first]))).rejects.toMatchObject({ code: "forbidden" });
  await expect(reports.close(admin, close([first, second], { reason: " " }))).rejects.toThrow("Informe o motivo.");
  state.target!.moderation = { hiddenAt: 1, rule: "illegal", reason: "x" };
  state.notices.length = 0;

  await expect(reports.close(admin, close([first, second]))).rejects.toMatchObject({ code: "changed" });
  await reports.close(admin, close([first, second], { state: "hidden" }));
  const day = 24 * 60 * 60 * 1000;
  expect(state.reports.map(report => [report.closed!.outcome, (report.expiresAt! - report.closed!.at) / day])).toEqual([["hidden", 180], ["hidden", 180]]);
  expect(state.notices).toEqual([{ ...ad, title: "Bicicleta", event: "decided", accountId: "reader", outcome: "hidden", reason: "Conferimos" }]);
  expect(state.audits).toMatchObject([{ operation: "close_reports", actorId: "admin", reason: "Conferimos" }]);
  await expect(reports.close(admin, close([first], { state: "hidden" }))).rejects.toMatchObject({ code: "changed" });
});

test("the queue groups reports by content, the legal deadline first (TDM-042 v1)", async () => {
  const { state, dependencies } = contentReportFixture();
  const reports = createContentReports(dependencies);
  await reports.submitAnonymous(fraud);
  await reports.submitIdentified(reader, { ...intimate, id: "boat", category: "violence_against_women" });
  const hour = 60 * 60 * 1000;
  expect(await reports.listOpen()).toEqual([
    expect.objectContaining({ id: "boat", reports: [expect.objectContaining({ decideBy: state.reports[1]!.createdAt + 24 * hour, reporter: { name: "Ana", email: "reader@example.com" } })] }),
    expect.objectContaining({ id: "bike", reports: [expect.objectContaining({ category: "fraud" })] }),
  ]);
});

test("sending the same form again finds its report and sends the receipts again (TDM-043 v1)", async () => {
  const { state, dependencies } = contentReportFixture();
  const reports = createContentReports(dependencies);
  await reports.submitIdentified(reader, intimate);
  await reports.submitIdentified(reader, intimate);
  expect(state.reports).toHaveLength(1);
  expect(state.notices.slice(2)).toEqual(state.notices.slice(0, 2));
  for (const changed of [{ text: "Outro texto" }, { photos: ["back"] }, { id: "boat" }]) {
    await expect(reports.submitIdentified(reader, { ...intimate, ...changed })).rejects.toMatchObject({ code: "changed" });
  }
  await expect(reports.submitIdentified({ ...reader, uid: "other" }, intimate)).rejects.toMatchObject({ code: "changed" });
});

test("the owner hears the decision on the photos and its reason, never who reported (TDM-023 v1, TDM-044 v1)", async () => {
  for (const withholdNotice of [false, true]) {
    const { state, dependencies } = contentReportFixture();
    const reports = createContentReports(dependencies);
    await reports.submitIdentified(reader, intimate);
    await reports.close(admin, close([second], { removePhotos: ["front"], withholdNotice }));
    expect([state.withheld, state.purged, state.reports[0]!.closed]).toMatchObject([["front"], ["front"], { outcome: "photos", kept: [] }]);
    expect(state.ownerNotices).toEqual(withholdNotice ? [] : [{ ...ad, audience: "owner", event: "photos_removed", ownerId: "owner", title: "Bicicleta", reason: "Conferimos", auditId: "audit-1" }]);
    expect(state.audits).toMatchObject([{ operation: "close_reports", ownerNotified: !withholdNotice }]);
  }
});

test("the administrator decides photo by photo, and refuses one that is not of the content", async () => {
  const { state, dependencies } = contentReportFixture();
  const reports = createContentReports(dependencies);
  await reports.submitAnonymous({ ...intimate, submissionId: first, photos: ["front", "back"] });
  await expect(reports.close(admin, close([first], { removePhotos: ["other"] }))).rejects.toMatchObject({ code: "changed" });
  await reports.close(admin, close([first], { removePhotos: ["back"] }));
  expect([state.withheld, state.reports[0]!.closed!.kept]).toEqual([["back"], ["front"]]);
});

test("content in the owner's trash is not deleted yet", async () => {
  const { state, dependencies } = contentReportFixture();
  const reports = createContentReports(dependencies);
  await reports.submitAnonymous(fraud);
  state.target!.trashed = true;
  expect((await reports.listOpen())[0]).toMatchObject({ state: "trashed" });
  await reports.close(admin, close([first], { state: "trashed" }));
  expect(state.reports[0]!.closed!.outcome).toBe("removed");
});

test("a long queue closes in parts under one audit and one notice per person", async () => {
  const { state, dependencies } = contentReportFixture();
  const reports = createContentReports(dependencies);
  for (const submissionId of [first, second, third]) await reports.submitIdentified(reader, { ...intimate, submissionId, category: "fraud" });
  state.notices.length = 0;
  expect(await reports.close(admin, close([first, second, third]))).toEqual({ closed: 3 });
  expect(state.reports.every(report => report.closed?.outcome === "kept")).toBe(true);
  expect([state.audits.length, state.notices.length]).toEqual([1, 1]);
});

test("a claim to own the content is about a Negócio, identified, and changes nothing (TDM-036 v1, TDM-037 v1)", async () => {
  const { state, dependencies } = contentReportFixture();
  const reports = createContentReports(dependencies);
  const claim = { ...intimate, kind: "business", id: "padaria", category: "ownership", text: "Sou a dona", photos: [] };
  const { name: _name, ...anonymous } = claim;
  await expect(reports.submitAnonymous(anonymous)).rejects.toThrow("Para este motivo, envie com seu nome e e-mail.");
  await expect(reports.submitIdentified(reader, { ...claim, ...ad })).rejects.toThrow("Este motivo vale só para Negócios.");
  expect(state.reports).toEqual([]);
  expect(await reports.submitIdentified(reader, claim)).toEqual({ scheduled: false });
  expect([state.withheld, state.ownerNotices]).toEqual([[], []]);
});
