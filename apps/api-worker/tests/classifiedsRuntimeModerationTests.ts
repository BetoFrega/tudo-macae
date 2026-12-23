import { expect, test, vi } from "vitest";
import { createClassifiedsPersistence, createClassifiedsCapabilities } from "../classifieds";
import type { PersistenceMetrics } from "@tudomacae/classifieds-persistence";
import { administratorDigestMail } from "../lib/administratorDigestMail";
import { createClassifiedsAdministratorDigestStore } from "../lib/db/classifiedsAdministratorDigest";
import { contentModerationReleased } from "../lib/contentModerationRelease";
import { createD1PhotoStore } from "../lib/db/classifiedsPhotos";
import { now, profile, category, save, adminActor, classifiedsDatabase } from "./classifiedsRuntimeHarness";

const owner = { ...adminActor, uid: "owner", admin: false, editor: false, emailVerified: true };
const listedAd = (id: string, profileId = "profile", status = "active") => ({ kind: "ad", id, body: {
  userId: "owner", advertiserProfileId: profileId, title: `Anúncio ${id}`, text: "Texto do anúncio com detalhes suficientes.", slug: id, categoryId: "category", subcategoryId: "subcategory", status, createdAt: now, images: [],
} });
const subcategory = { kind: "subcategory", id: "subcategory", namespace: "category", body: { name: "Subcategoria", slug: "subcategory", order: 1, isActive: true, categoryId: "category" } };
const accounts = new Map([["owner", { name: "Dono", email: "dono@example.com" }], ["admin", { email: "admin@example.com" }]]);

async function compose(moderationReleased = async () => true) {
  const database = await classifiedsDatabase();
  const metrics: PersistenceMetrics[] = [];
  const mails: { to: string; subject: string; text: string }[] = [];
  let at = now;
  const persistence = createClassifiedsPersistence({ database, observe: (entry) => {
    metrics.push(entry);
  } });
  const as = (actor?: typeof owner) => createClassifiedsCapabilities({ persistence, ...(actor ? { actor } : {}), correlationId: crypto.randomUUID(), now: () => at++, offeringFlag: async () => "enabled" as const,
    sendMail: async mail => void mails.push(mail), publicOrigin: "https://tudomacae.test", administratorEmails: async () => ["admin@example.com"], moderationReleased,
    moderationAccounts: { find: async ids => new Map([...accounts].filter(([id]) => ids.includes(id))), roleChanges: { read: async () => ({ items: [], more: false }) } } });
  return { persistence, photos: createD1PhotoStore(database, persistence), metrics, mails, titular: as(owner), visitor: as(), admin: as({ ...adminActor, emailVerified: true }) };
}

const publicIds = async (visitor: Awaited<ReturnType<typeof compose>>["visitor"]) => ({
  page: (await visitor.read("ads.page", { scope: { kind: "all" }, limit: 10 }) as { items: { id: string }[] }).items.map(ad => ad.id).sort(),
  sitemap: (await visitor.read("ads.sitemap", {}) as { id: string }[]).map(ad => ad.id).sort(),
});

test("a hidden Negócio leaves every public read with its ads and returns as it was on restore", async () => {
  await save(profile(), category("category"), subcategory, listedAd("live"), listedAd("held", "profile", "paused"), listedAd("own"), profile("other"), listedAd("foreign", "other"));
  const { titular, visitor, admin, photos, mails, metrics } = await compose();
  await admin.write("moderation.hide", { kind: "ad", id: "own", rule: "misleading", reason: "Preço falso" });
  expect(await publicIds(visitor)).toEqual({ page: ["foreign", "live"], sitemap: ["foreign", "live"] });

  expect(await admin.write("moderation.hide", { kind: "business", id: "profile", rule: "misleading", reason: "Golpe" })).toMatchObject({ changed: true, hidden: true, ads: expect.arrayContaining(["live", "held", "own"]) });

  expect(await visitor.read("business.read", { id: "profile" })).toBeNull();
  expect(await visitor.read("profiles.public", { id: "profile" })).toBeNull();
  expect(await visitor.read("business.sitemap", null)).toEqual([expect.objectContaining({ id: "other" })]);
  expect(await visitor.read("profiles.area", { categoryId: "category", subcategoryId: "subcategory" })).toEqual([expect.objectContaining({ id: "other" })]);
  expect(await visitor.read("ads.forProfile", { profileId: "profile" })).toEqual([]);
  expect(await publicIds(visitor)).toEqual({ page: ["foreign"], sitemap: ["foreign"] });
  expect(await photos.read(reader => reader.owner("ad", "live"))).toMatchObject({ hidden: true });
  metrics.length = 0;
  expect(await visitor.read("ads.read", { id: "live" })).toBeNull();
  // The ad and its Negócio's moderation come back in one round trip.
  expect(metrics).toHaveLength(1);

  expect(await titular.read("profiles.mine", null)).toEqual(expect.arrayContaining([expect.objectContaining({ id: "profile", moderation: { hiddenAt: expect.any(Number), rule: "misleading", reason: "Golpe" } })]));
  expect(await titular.read("ads.forOwner", { userId: "owner" })).toEqual(expect.arrayContaining([expect.objectContaining({ id: "live", businessHidden: true }), expect.objectContaining({ id: "own", moderation: expect.objectContaining({ reason: "Preço falso" }) })]));

  await admin.write("moderation.restore", { kind: "business", id: "profile", reason: "Confirmado" });
  expect(await visitor.read("business.read", { id: "profile" })).not.toBeNull();
  // The paused ad stays paused and the ad hidden on its own stays hidden.
  expect(await publicIds(visitor)).toEqual({ page: ["foreign", "live"], sitemap: ["foreign", "live"] });
  expect(mails.map(mail => [mail.to, mail.subject])).toEqual([
    ["dono@example.com", "Ocultamos o anúncio “Anúncio own” no Tudo Macaé"],
    ["dono@example.com", "Ocultamos o negócio “Negócio” no Tudo Macaé"],
    ["dono@example.com", "Liberamos o negócio “Negócio” no Tudo Macaé"],
  ]);
  expect(mails[1]!.text).toContain("Regra: Informações falsas ou enganosas. Leia os Termos de Uso: https://tudomacae.test/termos-e-condicoes\nMotivo: Golpe\n");
  expect(mails[1]!.text).toContain("https://tudomacae.test/minha-conta/perfis");
});

test("the owner may edit and ask for a review, but only an administrator brings the content back", async () => {
  await save(profile(), category("category"), subcategory, listedAd("live"), profile("other"));
  const { titular, visitor, admin, mails } = await compose();
  await expect(titular.write("moderation.hide", { kind: "ad", id: "live", rule: "misleading", reason: "x" })).rejects.toMatchObject({ code: "forbidden" });
  await expect(visitor.write("moderation.hide", { kind: "ad", id: "live", rule: "misleading", reason: "x" })).rejects.toMatchObject({ reason: "forbidden" });
  await expect(titular.read("moderation.history", {})).rejects.toMatchObject({ reason: "forbidden" });
  await admin.write("moderation.hide", { kind: "business", id: "profile", rule: "misleading", reason: "Golpe" });

  await titular.write("profiles.update", { id: "profile", title: "Outro nome", contacts: [{ number: "22999999999", isWhatsapp: true }] });
  await titular.write("ads.status", { id: "live", status: "paused" });
  await titular.write("ads.status", { id: "live", status: "active" });
  await expect(titular.write("ads.update", { id: "live", advertiserProfileId: "other", title: "Anúncio live", text: "Texto do anúncio com detalhes suficientes.", categoryId: "category", subcategoryId: "subcategory" })).rejects.toMatchObject({ code: "conflict" });
  expect(await visitor.read("business.read", { id: "profile" })).toBeNull();
  expect(await visitor.read("ads.read", { id: "live" })).toBeNull();

  await titular.write("moderation.requestReview", { kind: "business", id: "profile", message: "Sou o dono de verdade" });
  await admin.write("moderation.keep", { kind: "business", id: "profile", reason: "Falta prova" });
  expect(mails.map(mail => [mail.to, mail.subject]).slice(1)).toEqual([
    ["admin@example.com", "Pedido de revisão: Outro nome"],
    ["dono@example.com", "Mantivemos o negócio “Outro nome” oculto no Tudo Macaé"],
  ]);
  expect(mails[1]!.text).not.toContain("Sou o dono de verdade");
  expect(await visitor.read("business.read", { id: "profile" })).toBeNull();
});

test("the history lists moderation and deletions newest first, and a deletion by an administrator needs a reason", async () => {
  await save(profile(), category("category"), subcategory, listedAd("live"), listedAd("own"),
    { kind: "audit", id: "unordered", body: { actorId: "admin", operation: "deleteIdentity", profileId: "gone", at: now } },
    { kind: "audit", id: "notice", namespace: "administrator_notice_failure", body: { createdAt: now } },
    { kind: "audit", id: "edit", namespace: "advertiser_profile_administrative_activity", body: { actorId: "admin", operation: "update", profileId: "profile", createdAt: now } });
  const { titular, admin, persistence, mails } = await compose();
  await expect(admin.write("ads.delete", { id: "live" })).rejects.toMatchObject({ code: "reason-required" });
  expect(await persistence.read("ad", "live")).not.toBeNull();
  await admin.write("ads.delete", { id: "live", reason: "Duplicado" });
  await titular.write("ads.delete", { id: "own" });
  await admin.write("moderation.hide", { kind: "business", id: "profile", rule: "misleading", reason: "Golpe" });
  const preview = await admin.read("profiles.identity.preview", { id: "profile" }) as { confirmationToken: string; title: string };
  await admin.write("profiles.identity.delete", { id: "profile", confirmationToken: preview.confirmationToken, confirmedTitle: preview.title, reason: "Golpe confirmado", idempotencyKey: "delete" });

  expect(await admin.read("moderation.history", {})).toEqual({ items: [
    expect.objectContaining({ operation: "delete_profile", actor: { email: "admin@example.com" }, target: { kind: "business", id: "profile", title: "Negócio" }, reason: "Golpe confirmado" }),
    expect.objectContaining({ operation: "hide", target: { kind: "business", id: "profile", title: "Negócio" }, rule: "misleading", reason: "Golpe", ownerNotified: true }),
    expect.objectContaining({ operation: "delete_ad", target: { kind: "ad", id: "live", title: "Anúncio live" }, reason: "Duplicado" }),
  ] });
  expect(mails.map(mail => mail.subject)).toEqual(["Excluímos o anúncio “Anúncio live” do Tudo Macaé", "Ocultamos o negócio “Negócio” no Tudo Macaé", "Excluímos o perfil “Negócio” do Tudo Macaé"]);
});

test("a hide the law forbids telling is invisible to the owner and stays on the administrators' side", async () => {
  await save(profile(), category("category"), subcategory, listedAd("live"));
  const { titular, visitor, admin, mails } = await compose();
  await admin.write("moderation.hide", { kind: "business", id: "profile", rule: "legal_order", reason: "Ordem judicial", withholdNotice: true });
  expect(await visitor.read("ads.read", { id: "live" })).toBeNull();
  const seen = JSON.stringify([await titular.read("profiles.mine", null), await titular.read("ads.forOwner", { userId: "owner" }), await titular.read("ads.owned", { id: "live" }), await titular.read("profiles.private", { id: "profile" })]);
  expect(seen).not.toMatch(/moderation|businessHidden|Ordem judicial/u);
  await expect(titular.write("ads.create", { id: "new", advertiserProfileId: "profile", title: "Anúncio novo", text: "Texto do anúncio com detalhes suficientes.", categoryId: "category", subcategoryId: "subcategory" })).rejects.toMatchObject({ message: expect.not.stringContaining("ocult") });
  await admin.write("moderation.hide", { kind: "ad", id: "live", rule: "misleading", reason: "Preço falso" });
  await admin.write("moderation.restore", { kind: "ad", id: "live", reason: "Preço corrigido" });
  await admin.write("moderation.hide", { kind: "ad", id: "live", rule: "misleading", reason: "Preço falso" });
  expect(mails).toEqual([]);
  expect(JSON.stringify(await titular.read("ads.owned", { id: "live" }))).not.toMatch(/moderation|Preço falso/u);
  expect(await titular.read("business.referralProgress", { ids: ["profile"] })).toMatchObject([{ hasPublishedAd: true }]);
  await expect(admin.write("ads.delete", { id: "live" })).rejects.toMatchObject({ message: expect.stringContaining("O dono não será avisado") });
  await admin.write("ads.delete", { id: "live", reason: "Ordem judicial" });
  expect(mails).toEqual([]);
  expect(await admin.read("moderation.history", {})).toMatchObject({ items: ["delete_ad", "hide", "restore", "hide", "hide"].map(operation => ({ operation, ownerNotified: false, noticeWithheld: true })) });
  const preview = await admin.read("profiles.identity.preview", { id: "profile" }) as { confirmationToken: string; title: string };
  await admin.write("profiles.identity.delete", { id: "profile", confirmationToken: preview.confirmationToken, confirmedTitle: preview.title, reason: "Ordem judicial", idempotencyKey: "delete" });
  expect(mails).toEqual([]);
  expect((await admin.read("moderation.history", {}) as { items: unknown[] }).items[0]).toMatchObject({ operation: "delete_profile", ownerNotified: false, noticeWithheld: true });
});

test("an ad hidden under a Negócio hidden without notice can be contested once the Negócio returns", async () => {
  await save(profile(), category("category"), subcategory, listedAd("live"), listedAd("own"));
  const { titular, admin } = await compose();
  const mine = async () => Object.fromEntries((await titular.read("ads.forOwner", { userId: "owner" }) as { id: string; moderation?: unknown }[]).map(ad => [ad.id, ad.moderation]));
  const told = expect.objectContaining({ reason: "Preço falso" });
  const contest = { kind: "ad", id: "live", message: "O preço está certo" };
  await admin.write("moderation.hide", { kind: "ad", id: "own", rule: "misleading", reason: "Preço falso" });
  await admin.write("moderation.hide", { kind: "business", id: "profile", rule: "legal_order", reason: "Ordem judicial", withholdNotice: true });
  await admin.write("moderation.hide", { kind: "ad", id: "live", rule: "misleading", reason: "Preço falso" });
  // The owner already knew of the hide that came before the Negócio's.
  expect(await mine()).toEqual({ live: undefined, own: told });
  await expect(titular.write("moderation.requestReview", contest)).rejects.toMatchObject({ message: expect.stringContaining("não está mais oculta") });

  await admin.write("moderation.restore", { kind: "business", id: "profile", reason: "Ordem encerrada" });
  expect(await mine()).toEqual({ live: told, own: told });
  expect(await titular.write("moderation.requestReview", contest)).toMatchObject({ changed: true, hidden: true });
});

test.each([["error code", async () => ({ value: false, errorCode: "PROVIDER_NOT_READY" }), "PROVIDER_NOT_READY"], ["exception", async () => Promise.reject(new TypeError("down")), "TypeError"]])("a Flagship %s closes moderation and is reported", async (_failure, getBooleanDetails, causeCode) => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    expect(await contentModerationReleased({ FLAGS: { getBooleanDetails }, WORKERS_ENVIRONMENT: "test" }, "request")).toBe(false);
    expect(warn.mock.calls.map(([line]) => JSON.parse(String(line)) as unknown)).toEqual([expect.objectContaining({ event: "feature_flag_evaluation_failed", flagKey: "content-moderation", environment: "test", correlationId: "request", causeCode })]);
  }
  finally {
    warn.mockRestore();
  }
});

test.each([["off", async () => false], ["unavailable", () => contentModerationReleased({ FLAGS: { getBooleanDetails: async () => Promise.reject(new Error("Flagship unavailable")) } }, "request")]])("with the release %s nothing new is hidden, and what was hidden can be reviewed and restored", async (_state, released) => {
  await save(profile(), category("category"), subcategory, listedAd("live"), listedAd("own"));
  await (await compose()).admin.write("moderation.hide", { kind: "business", id: "profile", rule: "misleading", reason: "Golpe" });
  const { titular, visitor, admin, persistence, mails } = await compose(released);
  await titular.write("moderation.requestReview", { kind: "business", id: "profile", message: "Sou eu" });
  await admin.write("moderation.restore", { kind: "business", id: "profile", reason: "Confirmado" });
  expect(await visitor.read("business.read", { id: "profile" })).not.toBeNull();
  await expect(admin.write("moderation.hide", { kind: "ad", id: "live", rule: "misleading", reason: "Golpe" })).rejects.toThrow();
  mails.length = 0;
  await admin.write("ads.delete", { id: "own" });
  expect(await persistence.read("ad", "own")).toBeNull();
  expect(mails).toEqual([]);
});

test("the owner's own words leave the history before the decisions", async () => {
  await save(profile(), category("category"), subcategory);
  const { titular, admin, persistence } = await compose();
  await admin.write("moderation.hide", { kind: "business", id: "profile", rule: "misleading", reason: "Golpe" });
  await titular.write("moderation.requestReview", { kind: "business", id: "profile", message: "Sou eu" });
  const { items } = await persistence.page({ kind: "audit", administrativeHistory: true, order: "createdDesc", limit: 10 });
  expect(items.map(({ body }) => [body.operation, (Number(body.expiresAt) - Number(body.createdAt)) / 86_400_000])).toEqual([["request_review", 180], ["hide", 730]]);
});

test("a failed notice leaves the decision in place and reaches the next daily digest", async () => {
  await save(profile(), category("category"), subcategory);
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  const admin = createClassifiedsCapabilities({ persistence, actor: adminActor, correlationId: "notice", moderationReleased: async () => true, now: () => now, publicOrigin: "https://tudomacae.test",
    sendMail: async () => { throw new Error("Mail unavailable"); }, moderationAccounts: { find: async () => new Map([["owner", { email: "dono@example.com" }]]), roleChanges: { read: async () => ({ items: [], more: false }) } } });
  await admin.write("moderation.hide", { kind: "business", id: "profile", rule: "misleading", reason: "Golpe" });
  expect((await persistence.read("profile", "profile"))?.body.moderation).toEqual({ hiddenAt: now, rule: "misleading", reason: "Golpe" });
  const { noticeFailures } = await createClassifiedsAdministratorDigestStore(persistence).readSince(now - 1);
  expect(noticeFailures).toEqual([{ moderated: { kind: "business", title: "Negócio" }, audience: "owner", at: now }]);
  const { text } = administratorDigestMail("admin@example.com", { businesses: [], ads: [], noticeFailures, openReports: [] }, "https://tudomacae.test");
  expect(text).toContain("O aviso da decisão sobre Negócio não chegou ao dono.\n  https://tudomacae.test/admin/historico");
  expect(text).not.toContain("dono@example.com");
  const preview = await admin.read("profiles.identity.preview", { id: "profile" }) as { confirmationToken: string; title: string };
  await admin.write("profiles.identity.delete", { id: "profile", confirmationToken: preview.confirmationToken, confirmedTitle: preview.title, reason: "Golpe", idempotencyKey: "delete" });
  expect(await admin.read("moderation.history", {})).toEqual({ items: expect.arrayContaining([
    expect.objectContaining({ operation: "delete_profile", ownerNotified: true, noticeFailed: true }), expect.objectContaining({ operation: "hide", ownerNotified: true, noticeFailed: true }),
  ]) });
});
