import { expect, onTestFinished, test, vi } from "vitest";
import { administratorDigestMail } from "../lib/administratorDigestMail";
import { searchChangesOf } from "../lib/siteSearchChanges";
import { createClassifiedsAdministratorDigestStore, recordNoticeFailures } from "../lib/db/classifiedsAdministratorDigest";
import { accounts, compose, content, day, type Queue } from "./contentReportHarness";
import { createClassifiedsPersistence } from "../classifieds";
import { classifiedsDatabase, now, profile, category, save } from "./classifiedsRuntimeHarness";

test("an anonymous report stores no account even from a signed-in browser, waits in the queue and expires after its decision", async () => {
  await save(profile(), category("category"));
  const { persistence, mails, reader, visitor, admin } = await compose();
  await reader.write("reports.submitAnonymous", { submissionId: crypto.randomUUID(), ...content, category: "fraud", text: "Pediu depósito antes" });
  const stored = (await persistence.page({ kind: "audit", namespace: "content_report" })).items;
  expect(stored.map(record => record.body)).toEqual([{ targetKind: "business", targetId: "profile", title: "Negócio", category: "fraud", text: "Pediu depósito antes", createdAt: now }]);
  expect(mails.map(mail => [mail.to, mail.subject])).toEqual([["admin@example.com", "Denúncia urgente no Tudo Macaé: Suspeita de golpe"]]);
  expect(mails[0]!.text).not.toContain("depósito");
  expect((await createClassifiedsAdministratorDigestStore(persistence).readSince(0)).openReports).toEqual([{ title: "Negócio", category: "fraud", createdAt: now }]);
  for (const refused of [reader, visitor]) await expect(refused.read("reports.open", null)).rejects.toMatchObject({ reason: "forbidden" });

  const [group] = await admin.read("reports.open", null) as Queue;
  expect(group).toMatchObject({ id: "profile", state: "visible", reports: [{ id: stored[0]!.id }] });
  await admin.write("reports.close", { ...content, state: "visible", reports: [stored[0]!.id], reason: "Sem indício de golpe" });
  expect(await admin.read("reports.open", null)).toEqual([]);
  expect((await admin.read("moderation.history", {}) as { items: unknown[] }).items).toMatchObject([{ operation: "close_reports", reason: "Sem indício de golpe", target: { id: "profile" } }]);
  await persistence.expireAudits(now + 180 * day - 1);
  expect((await persistence.page({ kind: "audit", namespace: "content_report" })).items).toHaveLength(1);
  await persistence.expireAudits(now + 180 * day);
  expect((await persistence.page({ kind: "audit", namespace: "content_report" })).items).toEqual([]);
});

test("an identified intimate report takes the Negócio down before anyone decides, and each side hears only its part", async () => {
  await save(profile(), category("category"));
  const { persistence, mails, reader, visitor, admin } = await compose();
  await expect(visitor.write("reports.submitIdentified", { submissionId: crypto.randomUUID(), ...content, category: "intimate", name: "Ana", text: "Sou eu na foto" })).rejects.toMatchObject({ reason: "forbidden" });
  const input = { submissionId: crypto.randomUUID(), ...content, category: "intimate", name: "Ana", text: "Sou eu na foto" };
  const result = await reader.write("reports.submitIdentified", input);
  expect(result).toMatchObject({ hidden: { kind: "business", id: "profile", hidden: true } });
  expect(searchChangesOf("reports.submitIdentified", input, result)).toEqual([{ kind: "all" }]);
  expect(searchChangesOf("reports.submitIdentified", input, { hidden: null })).toEqual([]);
  expect(await visitor.read("business.read", { id: "profile" })).toBeNull();

  const to = (address: string) => mails.filter(mail => mail.to === address);
  expect(to("admin@example.com")[0]!.text).toContain("O conteúdo já saiu do site até você decidir.");
  expect(to("leitora@example.com")[0]!.subject).toBe("Recebemos sua denúncia no Tudo Macaé");
  const [ownerMail] = to("dono@example.com");
  expect(ownerMail!.text).toContain("Motivo: Ocultamos por precaução");
  expect(ownerMail!.text).not.toMatch(/Ana|íntim|leitora/u);

  const [group] = await admin.read("reports.open", null) as Queue;
  expect(group).toMatchObject({ state: "hidden", reports: [{ decideBy: now + 2 * 60 * 60 * 1000, reporter: { name: "Ana", email: "leitora@example.com" } }] });
  await admin.write("reports.close", { ...content, state: "hidden", reports: group!.reports.map(report => report.id), hide: { rule: "adult" }, reason: "A imagem viola os Termos" });
  expect(to("leitora@example.com")[1]!.text).toContain("ocultamos o conteúdo do site.\nMotivo: A imagem viola os Termos");
  const [, decision, ...repeated] = to("dono@example.com");
  expect(decision!.text).toContain("decidiu manter a ocultação");
  expect(decision!.text).toContain("Motivo: A imagem viola os Termos");
  expect(repeated).toEqual([]);
  expect(await persistence.read("profile", "profile")).toMatchObject({ body: { title: "Negócio", moderation: { rule: "adult", reason: "A imagem viola os Termos" } } });
});

test("nothing is accepted while the release or the hiding it relies on is off or unknown, or without a limiter", async () => {
  await save(profile(), category("category"));
  const report = { submissionId: crypto.randomUUID(), ...content, category: "spam", text: "Repetido" };
  for (const gates of [{}, { reportsReleased: async () => false, admitReport: async () => true }, { reportsReleased: async () => true }, { reportsReleased: async () => true, admitReport: async () => true, moderationReleased: async () => false }]) {
    const { visitor, persistence } = await compose(gates);
    await expect(visitor.write("reports.submitAnonymous", report)).rejects.toMatchObject({ name: "ModerationError" });
    expect((await persistence.page({ kind: "audit", namespace: "content_report" })).items).toEqual([]);
  }
});

test("decided reports and reports of other content cost no extra read", async () => {
  await save(profile(), category("category"));
  const decided = Array.from({ length: 52 }, (_, n) => ({ kind: "audit", namespace: "content_report", id: `decided-${n}`, body: { targetKind: "ad", targetId: "other", title: "Outro", category: "spam", text: "Repetido", createdAt: now, closed: { at: now, outcome: "kept" }, expiresAt: now + 1 } }));
  for (let start = 0; start < decided.length; start += 13) await save(...decided.slice(start, start + 13));
  const { persistence } = await compose();
  let pages = 0;
  const counted = { ...persistence, page: (...args: Parameters<typeof persistence.page>) => {
    if (args[0].namespace === "content_report") pages += 1;
    return persistence.page(...args);
  } };
  const { reader, admin } = await compose({ persistence: counted, reportsReleased: async () => true, admitReport: async () => true });
  const submissionId = crypto.randomUUID();
  await reader.write("reports.submitIdentified", { submissionId, ...content, category: "fraud", name: "Ana", text: "Pediu depósito" });
  expect(pages).toBe(1);
  expect(await admin.read("reports.open", null)).toMatchObject([{ reports: [{ id: submissionId }] }]);
  expect(pages).toBe(2);
  await admin.write("reports.close", { ...content, state: "visible", reports: [submissionId], reason: "Sem indício" });
  expect(pages).toBe(3);
});

test("an ad follows its Negócio: hidden with it, gone while it is in the trash, and closed to new reports in both", async () => {
  await save(profile(), category("category"), { kind: "ad", id: "ad", body: { userId: "owner", advertiserProfileId: "profile", title: "Anúncio", text: "Descrição do anúncio.", slug: "anuncio", categoryId: "category", subcategoryId: "subcategory", status: "active", createdAt: now, images: [] } });
  const { mails, reader, visitor, admin } = await compose();
  const reported = { kind: "ad" as const, id: "ad" };
  const queue = async () => await admin.read("reports.open", null) as Queue;
  const refuse = async (...targets: { kind: "business" | "ad"; id: string }[]) => {
    for (const target of targets) await expect(visitor.write("reports.submitAnonymous", { submissionId: crypto.randomUUID(), ...target, category: "spam", text: "Repetido" })).rejects.toMatchObject({ name: "ModerationError" });
  };
  await reader.write("reports.submitIdentified", { submissionId: crypto.randomUUID(), ...reported, category: "fraud", name: "Ana", text: "Pediu depósito" });
  expect((await queue())[0]).toMatchObject({ id: "ad", state: "visible" });

  await save({ ...profile(), body: { ...profile().body, trashedAt: now } });
  expect((await queue())[0]).toMatchObject({ state: "trashed" });
  await refuse(content, reported);

  await save(profile());
  await admin.write("moderation.hide", { ...content, rule: "misleading", reason: "Golpe confirmado" });
  const [group] = await queue();
  expect(group).toMatchObject({ state: "hidden" });
  await refuse(content, reported);
  await admin.write("reports.close", { ...reported, state: "hidden", reports: group!.reports.map(report => report.id), reason: "O negócio aplicava golpes" });
  expect(mails.filter(mail => mail.to === "leitora@example.com").at(-1)!.text).toContain("ocultamos o conteúdo do site.");
});

test("a repeated submission stores nothing", async () => {
  await save(profile(), category("category"));
  const { visitor, admin } = await compose();
  const report = { submissionId: crypto.randomUUID(), ...content, category: "fraud", text: "Pediu depósito" };
  for (const submission of [report, report]) await visitor.write("reports.submitAnonymous", submission);
  const [group] = await admin.read("reports.open", null) as Queue;
  expect(group!.reports).toHaveLength(1);
});

test("the notices of a stored report do not depend on the client that waits for its answer", async () => {
  await save(profile(), category("category"));
  const background: Promise<unknown>[] = [];
  const { reader, mails } = await compose({ reportsReleased: async () => true, admitReport: async () => true, waitUntil: work => void background.push(work) });
  void reader.write("reports.submitIdentified", { submissionId: crypto.randomUUID(), ...content, category: "intimate", name: "Ana", text: "Sou eu na foto" });
  await vi.waitFor(() => expect(background).not.toHaveLength(0));
  expect(mails).toEqual([]);
  for (let index = 0; index < background.length; index += 1) await background[index];
  expect(mails.map(mail => mail.to).sort()).toEqual(["admin@example.com", "dono@example.com", "leitora@example.com"]);
});

test("the decision on more reports than one commit takes reaches its notices without the client", async () => {
  await save(profile(), category("category"));
  let background: Promise<unknown>[] = [];
  const { persistence, reader, admin, mails } = await compose({ reportsReleased: async () => true, admitReport: async () => true, waitUntil: work => void background.push(work) });
  const settle = async () => {
    for (let index = 0; index < background.length; index += 1) await background[index];
    background = [];
  };
  for (let count = 0; count < 15; count += 1) await reader.write("reports.submitIdentified", { submissionId: crypto.randomUUID(), ...content, category: "spam", name: "Ana", text: "Repetido" });
  await settle();
  const [group] = await admin.read("reports.open", null) as Queue;
  mails.length = 0;
  void admin.write("reports.close", { ...content, state: "visible", reports: group!.reports.map(report => report.id), reason: "Sem indício" });
  await vi.waitFor(() => expect(background).not.toHaveLength(0));
  expect(mails).toEqual([]);
  await settle();
  expect(mails.map(mail => mail.subject)).toEqual(["Decidimos sobre sua denúncia no Tudo Macaé"]);
  expect(await admin.read("reports.open", null)).toEqual([]);
  expect((await persistence.page({ kind: "audit", namespace: "content_moderation" })).items).toHaveLength(1);
});

test("content restored before its report is closed stays on the site when the same account reports it again", async () => {
  await save(profile(), category("category"));
  const { reader, admin } = await compose();
  const report = () => reader.write("reports.submitIdentified", { submissionId: crypto.randomUUID(), ...content, category: "intimate", name: "Ana", text: "Sou eu na foto" });
  await report();
  await admin.write("moderation.restore", { ...content, reason: "A imagem não é íntima" });
  expect(await report()).toEqual({ hidden: null });
  expect(await admin.read("reports.open", null)).toMatchObject([{ state: "visible", reports: [{}, {}] }]);
});

test("a second report of the same account hides the content however many newer decisions other content has", async () => {
  // The hide of the first report failed: the content is still public and nobody restored it.
  await save(profile(), category("category"), { kind: "audit", namespace: "content_report", id: crypto.randomUUID(), body: { targetKind: content.kind, targetId: content.id, title: "Negócio", category: "intimate", text: "Sou eu na foto", createdAt: now, reporter: { accountId: "reader", name: "Ana" } } });
  const { reader } = await compose();
  // One page more than the 32 reads a transaction accepts.
  const others = Array.from({ length: 33 * 25 }, (_, n) => ({ kind: "audit", namespace: "content_moderation", id: `other-${n}`, body: { operation: "restore", actorId: "admin", targetKind: "business", targetId: "other", title: "Outro", reason: "Confirmado", ownerNotified: true, createdAt: now + 1, expiresAt: now + 2 } }));
  for (let start = 0; start < others.length; start += 14) await save(...others.slice(start, start + 14));
  expect(await reader.write("reports.submitIdentified", { submissionId: crypto.randomUUID(), ...content, category: "intimate", name: "Ana", text: "Sou eu na foto" })).toMatchObject({ hidden: { kind: "business" } });
});

test("more failed notices than one commit accepts all reach the daily digest", async () => {
  const { persistence } = await compose();
  await recordNoticeFailures(persistence, Array.from({ length: 17 }, () => ({ reported: { kind: "ad" as const, title: "Anúncio" }, audience: "reporter" as const, at: now })), () => crypto.randomUUID());
  expect((await createClassifiedsAdministratorDigestStore(persistence).readSince(now - 1)).noticeFailures).toHaveLength(17);
});

test("a receipt that fails reaches the administrators through the daily digest", async () => {
  await save(profile(), category("category"));
  const { persistence, reader, mails } = await compose();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const { email } = accounts.get("reader")!;
    accounts.delete("reader");
    await reader.write("reports.submitIdentified", { submissionId: crypto.randomUUID(), ...content, category: "spam", name: "Ana", text: "Repetido" }).finally(() => accounts.set("reader", { email }));
    expect(warn.mock.calls.map(([line]) => JSON.parse(String(line)) as unknown)).toEqual([expect.objectContaining({ event: "content_report_notice_failed", causeCode: "ReporterUnreachable" })]);
  }
  finally {
    warn.mockRestore();
  }
  expect(mails).toEqual([]);
  const { noticeFailures } = await createClassifiedsAdministratorDigestStore(persistence).readSince(now - 1);
  expect(noticeFailures).toEqual([{ reported: { kind: "business", title: "Negócio" }, audience: "reporter", at: now }]);
  const { text } = administratorDigestMail("admin@example.com", { businesses: [], ads: [], noticeFailures: [...noticeFailures, { reported: { kind: "ad", title: "Bicicleta" }, audience: "administrators", at: now }], openReports: [] }, "https://tudomacae.test");
  expect(text).toContain("O aviso de uma denúncia urgente sobre Bicicleta não chegou a algum administrador.\n  https://tudomacae.test/admin/denuncias");
  expect(text).toContain("Um aviso sobre a denúncia de Negócio não chegou a quem denunciou.");
});

/** The first commit stores the report; the second would hide the content, and `decide` runs in between. */
async function reportWhile(decide: () => Promise<unknown>, report: object) {
  const { persistence } = await compose();
  let commits = 0;
  const racing = { ...persistence, transact: (async (...input) => {
    if (++commits === 2) await decide();
    return persistence.transact(...input);
  }) as typeof persistence.transact };
  const { reader, mails } = await compose({ reportsReleased: async () => true, admitReport: async () => true, persistence: racing });
  return { ...await reader.write("reports.submitIdentified", report) as { hidden: unknown }, mails };
}

test.each(["first", "second"])("a restoration that lands during an account's %s report is not undone", async (turn) => {
  await save(profile(), category("category"));
  const { reader, admin } = await compose();
  const intimate = () => ({ submissionId: crypto.randomUUID(), ...content, category: "intimate", name: "Ana", text: "Sou eu na foto" });
  if (turn === "second") await reader.write("reports.submitIdentified", intimate());
  const restore = async () => {
    if (turn === "first") await admin.write("moderation.hide", { ...content, rule: "adult", reason: "Cautela" });
    await admin.write("moderation.restore", { ...content, reason: "Não íntima" });
  };
  expect(await reportWhile(restore, intimate())).toMatchObject({ hidden: null });
  expect((await admin.read("reports.open", null) as Queue)[0]).toMatchObject({ state: "visible" });
});

test.each(["own", "earlier"])("an administrator who closes the account's %s report before the hide keeps the content on the site", async (closed) => {
  const id = { own: crypto.randomUUID(), earlier: crypto.randomUUID() };
  const intimate = { ...content, category: "intimate", name: "Ana", text: "Sou eu na foto" };
  // The hide of the earlier report failed, so the content is still public.
  await save(profile(), category("category"), ...(closed === "own" ? [] : [{ kind: "audit", namespace: "content_report", id: id.earlier, body: { targetKind: content.kind, targetId: content.id, title: "Negócio", category: "intimate", text: "Sou eu na foto", createdAt: now, reporter: { accountId: "reader", name: "Ana" } } }]));
  const { admin, persistence } = await compose();
  const close = () => admin.write("reports.close", { ...content, state: "visible", reports: [id[closed as keyof typeof id]], reason: "A imagem não é íntima" });
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  onTestFinished(() => warn.mockRestore());
  const { hidden, mails } = await reportWhile(close, { submissionId: id.own, ...intimate });
  expect(hidden).toBeNull();
  expect((await persistence.read("profile", content.id))?.body.moderation).toBeUndefined();
  expect(warn).not.toHaveBeenCalled();
  expect(mails.find(({ to }) => to === "admin@example.com")?.text).not.toContain("falhou");
});

test("the queue takes the same D1 round trips however much content it lists, and the menu count reads none of it", async () => {
  const ad = (n: number) => ({ kind: "ad", id: `ad-${n}`, body: { userId: "owner", advertiserProfileId: "profile", title: "Anúncio", text: "Descrição do anúncio.", slug: `anuncio-${n}`, categoryId: "category", subcategoryId: "subcategory", status: "active", createdAt: now, images: [] } });
  const report = (n: number) => ({ kind: "audit", namespace: "content_report", id: `report-${n}`, body: { targetKind: "ad", targetId: `ad-${n}`, title: "Anúncio", category: "child_safety", text: "Repetido", createdAt: now } });
  const metrics: { operation: string; statements: number }[] = [];
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase(), observe: metric => void metrics.push(metric) });
  const { admin } = await compose({ persistence });
  const measured = async (operation: "reports.open" | "reports.count") => {
    metrics.length = 0;
    const value = await admin.read(operation, null);
    return { value, trips: metrics.length, statements: metrics.reduce((sum, metric) => sum + metric.statements, 0) };
  };
  await save(profile(), category("category"), ad(0), report(0));
  const [one, counted] = [await measured("reports.open"), await measured("reports.count")];
  const more = Array.from({ length: 11 }, (_, n) => n + 1);
  await save(...more.map(ad));
  await save(...more.map(report));
  const twelve = await measured("reports.open");
  expect(twelve.value).toHaveLength(12);
  expect(twelve.trips).toBe(one.trips);
  expect(await measured("reports.count")).toEqual({ ...counted, value: 12 });
});
