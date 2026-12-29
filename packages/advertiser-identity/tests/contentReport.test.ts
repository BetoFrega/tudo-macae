import { expect, test } from "vitest";
import { createContentReports } from "../contentReport";
import { admin } from "./moderationFixture";
import { ad, contentReportFixture, reader } from "./contentReportFixture";

const [first, second, third, fourth] = ["1", "2", "3", "4"].map(digit => `00000000-0000-4000-8000-00000000000${digit}`) as [string, string, string, string];
const fraud = { ...ad, submissionId: first, category: "fraud", text: " Pediu depósito antes " };
const intimate = { ...ad, submissionId: second, category: "intimate", text: "Sou eu na foto", name: "Ana" };
const close = (reports: string[], state = "visible", reason = "Conferimos") => ({ ...ad, reports, state, reason });
const settled = { hide: { rule: "adult" as const } };
const hidden = { hiddenAt: 1, rule: "adult" as const, reason: "Por precaução", preventive: true as const };

test("an anonymous fraud report keeps nothing about its author and reaches the administrators at once", async () => {
  const { state, dependencies } = contentReportFixture();
  await createContentReports(dependencies).submitAnonymous(fraud);
  expect(state.reports).toEqual([{ id: first, targetKind: "ad", targetId: "bike", title: "Bicicleta", category: "fraud", text: "Pediu depósito antes", createdAt: 1 }]);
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
  await reports.submitAnonymous({ ...intimate, submissionId: first });
  expect(state.hides).toEqual([]);

  expect((await reports.submitIdentified(reader, intimate)).hidden).not.toBeNull();
  expect(state.notices.map(notice => notice.event)).toEqual(["urgent", "urgent", "received"]);
  expect(state.notices[1]).toMatchObject({ hidden: true });

  delete state.target!.moderation;
  await reports.close(admin, close([first, second]));
  expect((await reports.submitIdentified(reader, { ...intimate, submissionId: third })).hidden).toBeNull();
  expect((await reports.submitIdentified({ ...reader, uid: "other" }, { ...intimate, submissionId: fourth })).hidden).not.toBeNull();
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
  await expect(reports.close({ uid: "reader", admin: false }, close([first]))).rejects.toMatchObject({ code: "forbidden" });
  state.target!.moderation = { hiddenAt: 1, rule: "illegal", reason: "x" };
  state.notices.length = 0;

  await expect(reports.close(admin, close([first, second]))).rejects.toMatchObject({ code: "changed" });
  expect(state.audits).toEqual([]);
  await reports.close(admin, close([first, second], "hidden"));
  const day = 24 * 60 * 60 * 1000;
  expect(state.reports.map(report => [report.closed!.outcome, (report.expiresAt! - report.closed!.at) / day])).toEqual([["hidden", 180], ["hidden", 180]]);
  expect(state.notices).toEqual([{ ...ad, title: "Bicicleta", event: "decided", accountId: "reader", outcome: "hidden", reason: "Conferimos" }]);
  expect(state.audits).toMatchObject([{ operation: "close_reports", actorId: "admin", reason: "Conferimos" }]);
  await expect(reports.close(admin, close([first], "hidden"))).rejects.toMatchObject({ code: "changed" });
});

test("the queue groups reports by content, the legal deadline first", async () => {
  const { state, dependencies } = contentReportFixture();
  const reports = createContentReports(dependencies);
  await reports.submitAnonymous(fraud);
  await reports.submitAnonymous({ ...fraud, submissionId: third, category: "spam" });
  await reports.submitIdentified(reader, { ...intimate, id: "boat", category: "violence_against_women" });
  const hour = 60 * 60 * 1000;
  expect(await reports.listOpen()).toEqual([
    expect.objectContaining({ id: "boat", reports: [expect.objectContaining({ decideBy: state.reports[2]!.createdAt + 24 * hour, reporter: { name: "Ana", email: "reader@example.com" } })] }),
    expect.objectContaining({ id: "bike", reports: [expect.objectContaining({ category: "fraud" }), expect.objectContaining({ category: "spam" })] }),
  ]);
  expect((await reports.listOpen())[1]!.reports[0]).not.toHaveProperty("reporter");
});

test("sending the same form again finds its report, retries the hide and sends the receipts again", async () => {
  const { state, dependencies } = contentReportFixture();
  await createContentReports({ ...dependencies, hide: async () => null }).submitIdentified(reader, intimate);
  expect(state.notices).toMatchObject([{ event: "urgent", hidden: false, hideFailed: true }, { event: "received" }]);
  const reports = createContentReports(dependencies);
  expect((await reports.submitIdentified(reader, intimate)).hidden).not.toBeNull();
  expect([state.reports.length, state.hides.length]).toEqual([1, 1]);
  expect(state.notices.slice(2)).toEqual([{ ...ad, title: "Bicicleta", event: "urgent", category: "intimate", hidden: true }, { ...ad, title: "Bicicleta", event: "received", accountId: "reader" }]);
  await expect(reports.submitIdentified(reader, { ...intimate, text: "Outro texto" })).rejects.toMatchObject({ code: "changed" });
  await expect(reports.submitIdentified({ ...reader, uid: "other" }, intimate)).rejects.toMatchObject({ code: "changed" });
  await expect(reports.submitIdentified(reader, { ...intimate, id: "boat" })).rejects.toMatchObject({ code: "changed" });
  expect(state.hides).toHaveLength(1);
});

test("an account whose report was upheld cannot hide the content again after an administrator restores it", async () => {
  const { state, dependencies } = contentReportFixture();
  const reports = createContentReports(dependencies);
  await reports.submitIdentified(reader, intimate);
  state.target!.moderation = hidden;
  await reports.close(admin, { ...close([second], "hidden"), ...settled });
  delete state.target!.moderation;
  expect((await reports.submitIdentified(reader, { ...intimate, submissionId: third })).hidden).toBeNull();
});

test("an account cannot hide the content again between its restoration and the end of its report", async () => {
  const { state, dependencies } = contentReportFixture();
  const reports = createContentReports(dependencies);
  await reports.submitIdentified(reader, intimate);
  // Still open and never restored: a later report may repeat a hide that failed.
  expect((await reports.submitIdentified(reader, { ...intimate, submissionId: third })).hidden).not.toBeNull();
  state.restoredAt = ++state.at;
  expect((await reports.submitIdentified(reader, { ...intimate, submissionId: fourth })).hidden).toBeNull();
  expect((await reports.submitIdentified(reader, intimate)).hidden).toBeNull();
  expect(state.hides).toHaveLength(2);
});

test.each(["kept", "restored"])("only a new photo lets an account hide again content that an administrator %s", async (decision) => {
  const { state, dependencies } = contentReportFixture();
  const reports = createContentReports(dependencies);
  await reports.submitIdentified(reader, intimate);
  if (decision === "kept") await reports.close(admin, close([second], "visible"));
  else state.restoredAt = ++state.at;
  const again = async (submissionId: string) => (await reports.submitIdentified(reader, { ...intimate, submissionId })).hidden;
  state.photos = [];
  expect(await again(third)).toBeNull();
  state.photos = ["front", "new"];
  expect(await again(fourth)).not.toBeNull();
});

test("only an account with an open report may correct it while the content is hidden", async () => {
  const { state, dependencies } = contentReportFixture();
  const reports = createContentReports(dependencies);
  await reports.submitIdentified(reader, intimate);
  state.target!.moderation = hidden;
  const corrected = { ...intimate, submissionId: third, text: "Sou eu na segunda foto" };
  await expect(reports.submitIdentified({ ...reader, uid: "other" }, corrected)).rejects.toMatchObject({ code: "not-found" });
  await expect(reports.submitAnonymous({ ...fraud, submissionId: fourth })).rejects.toMatchObject({ code: "not-found" });
  expect((await reports.submitIdentified(reader, corrected)).hidden).toMatchObject({ hidden: true });
  expect(state.reports.map(({ text }) => text)).toEqual(["Sou eu na foto", "Sou eu na segunda foto"]);
  await reports.close(admin, { ...close([second, third], "hidden"), ...settled });
  await expect(reports.submitIdentified(reader, { ...corrected, submissionId: fourth })).rejects.toMatchObject({ code: "not-found" });
});

test("the decision on a preventive hide chooses its rule and whether the owner hears it", async () => {
  for (const withholdNotice of [false, true]) {
    const { state, dependencies } = contentReportFixture();
    const reports = createContentReports(dependencies);
    await reports.submitIdentified(reader, intimate);
    state.target!.moderation = hidden;
    expect((await reports.listOpen())[0]).toMatchObject({ state: "hidden", preventive: { rule: "adult", canNotify: true } });
    await expect(reports.close(admin, close([second], "hidden"))).rejects.toMatchObject({ code: "changed" });

    await reports.close(admin, { ...close([second], "hidden"), hide: { rule: "illegal", withholdNotice } });
    expect(state.target!.moderation).toEqual({ hiddenAt: 1, rule: "illegal", reason: "Conferimos", ...(withholdNotice ? { noticeWithheld: true } : {}) });
    expect(state.ownerNotices).toEqual(withholdNotice ? [] : [{ ...ad, audience: "owner", event: "confirmed", ownerId: "owner", title: "Bicicleta", rule: "illegal", reason: "Conferimos", auditId: "audit-1" }]);
    expect(state.audits).toMatchObject([{ operation: "close_reports", ownerNotified: !withholdNotice, rule: "illegal", ...(withholdNotice ? { noticeWithheld: true } : {}) }]);
  }
});

test("content in the owner's trash is not deleted yet, and a decision about a hide does not fit it", async () => {
  const { state, dependencies } = contentReportFixture();
  const reports = createContentReports(dependencies);
  await reports.submitAnonymous(fraud);
  state.target!.trashed = true;
  expect((await reports.listOpen())[0]).toMatchObject({ state: "trashed" });
  await expect(reports.close(admin, { ...close([first], "trashed"), ...settled })).rejects.toMatchObject({ code: "changed" });
  await reports.close(admin, close([first], "trashed"));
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

test("a decision that keeps a preventive hide answers the owner's review, which the administrator must have read", async () => {
  const { state, dependencies } = contentReportFixture();
  const reports = createContentReports(dependencies);
  await reports.submitIdentified(reader, intimate);
  const review = { requestedAt: 5, message: "A foto é minha" };
  state.target!.moderation = { ...hidden, review };
  expect((await reports.listOpen())[0]).toMatchObject({ preventive: { review } });
  await expect(reports.close(admin, { ...close([second], "hidden"), ...settled })).rejects.toMatchObject({ code: "changed" });
  await reports.close(admin, { ...close([second], "hidden"), hide: { ...settled.hide, reviewedAt: 5 } });
  expect(state.target!.moderation).toEqual({ hiddenAt: 1, rule: "adult", reason: "Conferimos" });
});

test("a claim to own the content is accepted only about a Negócio and with identification", async () => {
  const { state, dependencies } = contentReportFixture();
  const reports = createContentReports(dependencies);
  const claim = { ...intimate, kind: "business", id: "padaria", category: "ownership", text: "Sou a dona" };
  const { name: _name, ...anonymous } = claim;
  await expect(reports.submitAnonymous(anonymous)).rejects.toThrow("Para este motivo, envie com seu nome e e-mail.");
  await expect(reports.submitIdentified(reader, { ...claim, ...ad })).rejects.toThrow("Este motivo vale só para Negócios.");
  await expect(reports.submitIdentified({ uid: "reader" }, claim)).rejects.toMatchObject({ code: "unverified" });
  expect(state.reports).toEqual([]);
  expect(await reports.submitIdentified(reader, claim)).toEqual({ hidden: null });
  expect(state.hides).toEqual([]);
  expect(state.notices).toMatchObject([{ event: "received", accountId: "reader" }]);
});
