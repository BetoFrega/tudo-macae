import { expect, test } from "vitest";
import { createContentReports } from "../contentReport";
import { admin } from "./moderationFixture";
import { ad, contentReportFixture, reader } from "./contentReportFixture";

const fraud = { ...ad, category: "fraud", text: " Pediu depósito antes " };
const intimate = { ...ad, category: "intimate", text: "Sou eu na foto", name: "Ana" };
const close = (reports: string[], reason = "Conferimos") => ({ ...ad, reports, reason });

test("an anonymous fraud report keeps nothing about its author and reaches the administrators at once", async () => {
  const { state, dependencies } = contentReportFixture();
  await createContentReports(dependencies).submitAnonymous(fraud);
  expect(state.reports).toEqual([{ id: "1", targetKind: "ad", targetId: "bike", title: "Bicicleta", category: "fraud", text: "Pediu depósito antes", createdAt: 1 }]);
  expect(state.notices).toEqual([{ ...ad, title: "Bicicleta", event: "urgent", category: "fraud", hidden: false }]);
  expect(state.admitted).toEqual([undefined]);
});

test("an ordinary report waits for the digest", async () => {
  const { state, dependencies } = contentReportFixture();
  await createContentReports(dependencies).submitAnonymous({ ...fraud, category: "spam" });
  expect(state.notices).toEqual([]);
});

test("an identified intimate report hides at once; an anonymous one, or one already refused, does not", async () => {
  const { state, dependencies } = contentReportFixture();
  const reports = createContentReports(dependencies);
  await reports.submitAnonymous(intimate);
  expect(state.hides).toEqual([]);

  expect((await reports.submitIdentified(reader, intimate)).hidden).not.toBeNull();
  expect(state.notices.map(notice => notice.event)).toEqual(["urgent", "urgent", "received"]);
  expect(state.notices[1]).toMatchObject({ hidden: true });

  delete state.target!.moderation;
  await reports.close(admin, close(["1", "2"]));
  expect((await reports.submitIdentified(reader, intimate)).hidden).toBeNull();
  expect((await reports.submitIdentified({ ...reader, uid: "other" }, intimate)).hidden).not.toBeNull();
});

test("refuses a closed release, a spent limit, an unverified account and content nobody can see", async () => {
  const { state, dependencies } = contentReportFixture();
  await expect(createContentReports({ ...dependencies, released: async () => false }).submitAnonymous(fraud)).rejects.toMatchObject({ code: "unavailable" });
  await expect(createContentReports({ ...dependencies, admit: async () => false }).submitAnonymous(fraud)).rejects.toMatchObject({ code: "limit" });
  await expect(createContentReports(dependencies).submitIdentified({ uid: "reader", emailVerified: false }, intimate)).rejects.toMatchObject({ code: "unverified" });
  const hide = { hiddenAt: 1, rule: "adult" as const, reason: "x" };
  for (const target of [null, { ...state.target!, personal: true }, { ...state.target!, moderation: hide }, { ...state.target!, businessModeration: hide }, { ...state.target!, trashed: true as const }]) {
    state.target = target;
    await expect(createContentReports(dependencies).submitAnonymous(fraud)).rejects.toMatchObject({ code: "not-found" });
  }
  expect([state.reports, state.notices]).toEqual([[], []]);
});

test("the decision tells each identified person what the content is now and starts the retention", async () => {
  const { state, dependencies } = contentReportFixture();
  const reports = createContentReports(dependencies);
  await reports.submitAnonymous(fraud);
  await reports.submitIdentified(reader, { ...intimate, category: "child_safety" });
  await expect(reports.close({ uid: "reader", admin: false }, close(["1"]))).rejects.toMatchObject({ code: "forbidden" });
  state.target!.moderation = { hiddenAt: 1, rule: "illegal", reason: "x" };
  state.notices.length = 0;

  await reports.close(admin, close(["1", "2"]));
  const day = 24 * 60 * 60 * 1000;
  expect(state.reports.map(report => [report.closed!.outcome, (report.expiresAt! - report.closed!.at) / day])).toEqual([["hidden", 180], ["hidden", 184]]);
  expect(state.notices).toEqual([{ ...ad, title: "Bicicleta", event: "decided", accountId: "reader", outcome: "hidden", reason: "Conferimos" }]);
  expect(state.audits).toMatchObject([{ operation: "close_reports", actorId: "admin", reason: "Conferimos" }]);
  await expect(reports.close(admin, close(["1"]))).rejects.toMatchObject({ code: "changed" });
});

test("the queue groups reports by content, the legal deadline first", async () => {
  const { state, dependencies } = contentReportFixture();
  const reports = createContentReports(dependencies);
  await reports.submitAnonymous(fraud);
  await reports.submitAnonymous({ ...fraud, category: "spam" });
  await reports.submitIdentified(reader, { ...intimate, id: "boat", category: "violence_against_women" });
  const hour = 60 * 60 * 1000;
  expect(await reports.listOpen()).toEqual([
    expect.objectContaining({ id: "boat", reports: [expect.objectContaining({ decideBy: state.reports[2]!.createdAt + 24 * hour, reporter: { name: "Ana", email: "reader@example.com" } })] }),
    expect.objectContaining({ id: "bike", reports: [expect.objectContaining({ category: "fraud" }), expect.objectContaining({ category: "spam" })] }),
  ]);
  expect((await reports.listOpen())[1]!.reports[0]).not.toHaveProperty("reporter");
});
