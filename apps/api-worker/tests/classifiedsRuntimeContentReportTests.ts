import { expect, test, vi } from "vitest";
import { createClassifiedsCapabilities, createClassifiedsPersistence } from "../classifieds";
import { administratorDigestMail } from "../lib/administratorDigestMail";
import { searchChangesOf } from "../lib/siteSearchChanges";
import { isPhotoPreserved } from "../lib/db/classifiedsPreservedContent";
import { createClassifiedsAdministratorDigestStore, recordNoticeFailures } from "../lib/db/classifiedsAdministratorDigest";
import { now, profile, category, save, adminActor, classifiedsDatabase } from "./classifiedsRuntimeHarness";

const reader = { ...adminActor, uid: "reader", admin: false, editor: false, emailVerified: true };
const accounts = new Map([["owner", { email: "dono@example.com" }], ["reader", { email: "leitora@example.com" }]]);
const content = { kind: "business" as const, id: "profile" };
const day = 24 * 60 * 60 * 1000;

async function compose(gates: { persistence?: ReturnType<typeof createClassifiedsPersistence>; moderationReleased?: () => Promise<boolean>; reportsReleased?: () => Promise<boolean>; admitReport?: () => Promise<boolean>; waitUntil?: (work: Promise<unknown>) => void } = { reportsReleased: async () => true, admitReport: async () => true }) {
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase(), observe: () => undefined });
  const mails: { to: string; subject: string; text: string }[] = [];
  const as = (actor?: typeof reader) => createClassifiedsCapabilities({ persistence, ...(actor ? { actor } : {}), correlationId: crypto.randomUUID(), now: () => now, offeringFlag: async () => "enabled" as const,
    sendMail: async mail => void mails.push(mail), publicOrigin: "https://tudomacae.test", administratorEmails: async () => ["admin@example.com"], moderationReleased: async () => true, ...gates,
    moderationAccounts: { find: async ids => new Map([...accounts].filter(([id]) => ids.includes(id))), roleChanges: { read: async () => ({ items: [], more: false }) } } });
  return { persistence, mails, as, visitor: as(), reader: as(reader), admin: as({ ...adminActor, emailVerified: true }) };
}
type Queue = { id: string; state: string; reports: { id: string; reporter?: unknown }[] }[];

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

test("sixteen reports of one content close together and a repeated submission stores nothing", async () => {
  await save(profile(), category("category"));
  const { persistence, visitor, admin } = await compose();
  const reports = Array.from({ length: 16 }, () => ({ submissionId: crypto.randomUUID(), ...content, category: "fraud", text: "Pediu depósito" }));
  for (const report of [...reports, reports[0]!]) await visitor.write("reports.submitAnonymous", report);
  const [group] = await admin.read("reports.open", null) as Queue;
  expect(group!.reports).toHaveLength(16);
  await admin.write("reports.close", { ...content, state: "visible", reports: group!.reports.map(report => report.id), reason: "Sem indício de golpe" });
  expect(await admin.read("reports.open", null)).toEqual([]);
  expect((await persistence.page({ kind: "audit", namespace: "content_moderation" })).items).toHaveLength(1);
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
  const { reader, admin, mails } = await compose({ reportsReleased: async () => true, admitReport: async () => true, waitUntil: work => void background.push(work) });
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
  const { text } = administratorDigestMail("admin@example.com", { businesses: [], ads: [], noticeFailures, openReports: [] }, "https://tudomacae.test");
  expect(text).toContain("Um aviso sobre a denúncia de Negócio não chegou a quem denunciou.");
});

test("content reported for child abuse outlives its owner's deletion, for as long as the decision asks", async () => {
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase(), observe: () => undefined });
  const database = await classifiedsDatabase();
  const ad = { kind: "ad" as const, id: "ad", body: { userId: "owner", advertiserProfileId: "profile", title: "Anúncio", text: "Texto", slug: "anuncio", categoryId: "category", subcategoryId: "subcategory", status: "active", publicationState: "published", createdAt: now, images: [{ id: "photo", path: "ads/photo.png", order: 0 }] } };
  const target = { kind: "ad" as const, id: "ad" };
  const copies = async () => (await persistence.page({ kind: "audit", namespace: "content_preserved" })).items;
  const { visitor, admin, as } = await compose();
  const report = async (reported: { kind: "ad" | "business"; id: string }, category: string) => {
    const submissionId = crypto.randomUUID();
    await visitor.write("reports.submitAnonymous", { submissionId, ...reported, category, text: "Foto de criança" });
    return submissionId;
  };
  // The largest catalog and texts that the forms accept, and more: the copy must still fit one record.
  const items = Array.from({ length: 100 }, (_, n) => ({ id: `item-${n}`, name: "界".repeat(100), description: "界".repeat(1000), visible: true, price: { mode: "on_request" } }));
  const sourced = items.map(item => ({ ...item, source: { url: `https://example.com/${"界".repeat(1900)}`, checkedAt: now } }));
  const longAds = Array.from({ length: 24 }, (_, n) => ({ ...ad, id: `long-${n}`, body: { ...ad.body, createdAt: now - 1 - n, text: "界".repeat(10_000), images: [{ id: "photo", path: `ads/long-${n}.png`, order: 0 }] } }));
  await save(profile(), category("category"), ad, { kind: "catalog", id: "profile", body: { enabled: true, revision: 1, items: sourced } });
  for (let start = 0; start < longAds.length; start += 4) await save(...longAds.slice(start, start + 4));
  const fraud = await report(target, "fraud");
  expect(await copies()).toEqual([]);

  const unfounded = await report(target, "child_safety");
  expect(await isPhotoPreserved(database, "ads/photo.png")).toBe(true);
  await admin.write("reports.close", { ...target, state: "visible", reports: [fraud, unfounded], reason: "Nada encontrado" });
  expect(await copies()).toEqual([]);
  expect(await isPhotoPreserved(database, "ads/photo.png")).toBe(false);

  const founded = await report(content, "child_safety");
  const [copy, ...others] = await copies();
  expect(others).toEqual([]);
  expect(copy).toMatchObject({ id: founded, body: { targetId: "profile", content: { title: "Negócio" }, catalog: items } });
  const texts = copy!.body.ads as unknown[];
  expect(texts[0]).toMatchObject({ id: "ad", body: { title: "Anúncio", userId: "owner" } });
  expect(texts.length).toBeLessThan(25);
  expect(copy!.body.photos).toEqual(["profile-photos/profile/photo.jpg", "ads/photo.png", ...longAds.map(({ body }) => body.images[0]!.path)]);
  await admin.write("moderation.hide", { ...content, rule: "illegal", reason: "Abuso", withholdNotice: true });
  await admin.write("reports.close", { ...content, state: "hidden", reports: [founded], reason: "Comunicado" });
  await as({ ...reader, uid: "owner" }).write("ads.delete", { id: "ad" });
  expect(await persistence.read("ad", "ad")).toBeNull();
  await persistence.expireAudits(now + 184 * day - 1);
  expect(await isPhotoPreserved(database, "ads/photo.png")).toBe(true);
  await persistence.expireAudits(now + 184 * day);
  expect(await copies()).toEqual([]);
});

test("a restoration that lands while the same account reports again is not undone", async () => {
  await save(profile(), category("category"));
  const { persistence, reader, admin } = await compose();
  const intimate = () => ({ submissionId: crypto.randomUUID(), ...content, category: "intimate", name: "Ana", text: "Sou eu na foto" });
  await reader.write("reports.submitIdentified", intimate());
  let commits = 0;
  const racing = { ...persistence, transact: (async (...input) => {
    // The first commit stores the report; the second would hide the content.
    if (++commits === 2) await admin.write("moderation.restore", { ...content, reason: "A imagem não é íntima" });
    return persistence.transact(...input);
  }) as typeof persistence.transact };
  const late = await compose({ reportsReleased: async () => true, admitReport: async () => true, persistence: racing });
  expect(await late.reader.write("reports.submitIdentified", { ...intimate(), text: "Sou eu, de novo" })).toEqual({ hidden: null });
  expect((await admin.read("reports.open", null) as Queue)[0]).toMatchObject({ state: "visible" });
});
