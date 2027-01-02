import { expect, test } from "vitest";
import { z } from "zod";
import { createClassifiedsPersistence } from "../classifieds";
import { createClassifiedsBusinessReferrals } from "../lib/db/classifiedsBusinessReferrals";
import { profileData } from "../lib/db/classifiedsSupport";
import { ad, call, capability, category, classifiedsDatabase, now, ownerActor, profile } from "./classifiedsRuntimeHarness";

export const owner = { actor: ownerActor };
const fan = (uid: string) => ({ actor: { ...ownerActor, uid } });
export const accounts = [
  { uid: "bia", email: "bia@example.test", emailVerified: true },
  { uid: "caio", email: "caio@example.test", emailVerified: false },
  { uid: "duda", email: "duda@example.test", emailVerified: true },
  { uid: "owner", email: "owner@example.test", emailVerified: true },
];
const day = 24 * 60 * 60 * 1000;

/** "bolos" belongs to `owner`, arrived through "trilhas" and referred "paes", which published: 20 points. It has two new Ads, "bolo" and "brigadeiro". */
export async function seedStore() {
  const subcategory = { kind: "subcategory", id: "subcategory", namespace: "category", body: { name: "Bolos", slug: "bolos", order: 1, isActive: true, categoryId: "category" } };
  const bolos = { ...profile("bolos"), body: { ...profile("bolos").body, title: "Bolos da Ana", referredBy: "trilhas" } };
  const paes = { ...profile("paes"), body: { ...profile("paes").body, userId: "other", referredBy: "bolos" } };
  const published = (id: string, profileId: string, title: string) => ({ ...ad(id, profileId), body: { ...ad(id, profileId).body, title, slug: "bolo-de-pote", images: [{ id: "photo", path: `ad-images/${id}/photo.jpg`, order: 0 }], text: "Feito no dia.", categoryId: "category", subcategoryId: "subcategory", publicationState: "published" } });
  const result = await call({ action: "importRecords", records: [category("category"), subcategory, profile("trilhas"), bolos, paes, published("bolo", "bolos", "Bolo de pote"), published("brigadeiro", "bolos", "Brigadeiro"), { ...published("pao", "paes", "Pão"), body: { ...published("pao", "paes", "Pão").body, userId: "other" } }] });
  expect(result.error, result.message).toBeUndefined();
  for (const uid of ["bia", "caio", "duda", "owner"]) expect((await capability("favorites.add", { id: "bolos" }, fan(uid))).error).toBeUndefined();
  for (const uid of ["bia", "caio", "owner"]) await capability("offersConsent.change", { granted: true, source: "signup" }, fan(uid));
}

export const quote = z.object({ recipients: z.number(), balance: z.number(), refusal: z.string().optional(), nextAvailableAt: z.number().optional() }).loose();

test("a notice charges 10 points once per press, reaches only consenting confirmed favoriters other than the owner, and opens again after 7 days", async () => {
  await seedStore();
  const first = await capability("offerNotices.quote", { adId: "bolo" }, { ...owner, accounts });
  expect(first.error, first.message).toBeUndefined();
  expect(quote.parse(first.value)).toMatchObject({ recipients: 1, balance: 20, price: 10 });

  const key = crypto.randomUUID();
  const sent = await capability("offerNotices.send", { adId: "bolo", idempotencyKey: key }, { ...owner, accounts });
  expect(sent.value).toEqual({ outcome: "sending", recipients: 1, balance: 10 });
  expect(sent.mails).toEqual([expect.objectContaining({ to: "bia@example.test", subject: "Novidade de Bolos da Ana: Bolo de pote" }), expect.objectContaining({ to: "owner@example.test", subject: "Cópia: Novidade de Bolos da Ana: Bolo de pote" })]);
  expect(String(sent.mails![0]!.text)).toContain("https://www.tudomacae.test/anuncio/bolo/bolo-de-pote?utm_source=aviso-favoritos&utm_medium=email");
  expect(String(sent.mails![0]!.html)).toContain("https://www.tudomacae.test/api/classifieds/photos/public/ad-images%2Fbolo%2Fphoto.jpg?w=640");
  expect(sent.events).toEqual([{ name: "business_offer_notice_sent", actorId: "owner", businessId: "bolos", adId: "bolo", recipients: 1 }]);

  const repeated = await capability("offerNotices.send", { adId: "bolo", idempotencyKey: key }, { ...owner, accounts });
  expect(repeated.value).toEqual({ outcome: "sent", recipients: 1, balance: 10 });
  expect(repeated.mails).toEqual([]);
  expect((await (await classifiedsDatabase()).prepare("SELECT business_id, ad_id, points, recipients, spent_at, delivered_at FROM classifieds_point_spends").all()).results)
    .toEqual([{ business_id: "bolos", ad_id: "bolo", points: 10, recipients: 1, spent_at: now, delivered_at: now }]);

  const blocked = await capability("offerNotices.send", { adId: "brigadeiro", idempotencyKey: crypto.randomUUID() }, { ...owner, accounts, now: now + 6 * day });
  expect(blocked.value).toMatchObject({ outcome: "refused", quote: { refusal: "weekly-limit", nextAvailableAt: now + 7 * day, balance: 10 } });
  expect(blocked.mails).toEqual([]);
  expect((await capability("offerNotices.send", { adId: "bolo", idempotencyKey: crypto.randomUUID() }, { ...owner, accounts, now: now + 7 * day })).value).toMatchObject({ outcome: "refused", quote: { refusal: "already-announced" } });
  expect((await capability("offerNotices.send", { adId: "brigadeiro", idempotencyKey: crypto.randomUUID() }, { ...owner, accounts, now: now + 7 * day })).value).toMatchObject({ outcome: "sending", balance: 0 });
});

test("a notice the mail service refused entirely returns its points and week in D1", async () => {
  await seedStore();
  const refused = await capability("offerNotices.send", { adId: "bolo", idempotencyKey: crypto.randomUUID() }, { ...owner, accounts, refusedMail: ["bia@example.test"] });
  expect(refused.value).toEqual({ outcome: "sending", recipients: 1, balance: 10 });
  expect(refused.logs!.filter(log => log.event === "business_offer_notice")).toEqual([expect.objectContaining({ severity: "ERROR", outcome: "failed", businessId: "bolos", candidates: 1, accepted: 0, uncertain: 0, failed: 1, causeCode: "E_RECIPIENT_SUPPRESSED" })]);
  expect(refused.events).toEqual([]);
  expect(await (await classifiedsDatabase()).prepare("SELECT count(*) AS spends FROM classifieds_point_spends").first()).toEqual({ spends: 0 });
  expect(quote.parse((await capability("offerNotices.quote", { adId: "bolo" }, { ...owner, accounts })).value))
    .toEqual({ businessId: "bolos", businessTitle: "Bolos da Ana", adId: "bolo", adTitle: "Bolo de pote", price: 10, balance: 20, recipients: 1 });
});

test("a notice that only part of the mail service accepted logs how many failed and a bounded cause, without addresses", async () => {
  await seedStore();
  const confirmed = accounts.map(account => ({ ...account, emailVerified: true }));
  const sent = await capability("offerNotices.send", { adId: "bolo", idempotencyKey: crypto.randomUUID() }, { ...owner, accounts: confirmed, refusedMail: ["caio@example.test"] });
  expect(sent.value).toEqual({ outcome: "sending", recipients: 2, balance: 10 });
  const notice = sent.logs!.filter(log => log.event === "business_offer_notice");
  expect(notice).toEqual([expect.objectContaining({ severity: "WARNING", outcome: "partially_sent", businessId: "bolos", candidates: 2, accepted: 1, uncertain: 0, failed: 1, causeCode: "E_RECIPIENT_SUPPRESSED" })]);
  expect(JSON.stringify(notice)).not.toContain("@example.test");
});

test("a message abandoned at its deadline may still arrive, so the notice keeps its points and week", async () => {
  await seedStore();
  const key = crypto.randomUUID();
  const late = await capability("offerNotices.send", { adId: "bolo", idempotencyKey: key }, { ...owner, accounts, lateMail: ["bia@example.test"] });
  expect(late.value).toEqual({ outcome: "sending", recipients: 1, balance: 10 });
  expect(late.logs!.filter(log => log.event === "business_offer_notice")).toEqual([expect.objectContaining({ severity: "WARNING", outcome: "uncertain", businessId: "bolos", candidates: 1, accepted: 0, uncertain: 1, failed: 0 })]);
  expect((await (await classifiedsDatabase()).prepare("SELECT recipients, delivered_at FROM classifieds_point_spends").all()).results).toEqual([{ recipients: 1, delivered_at: now }]);
  expect((await capability("offerNotices.send", { adId: "bolo", idempotencyKey: key }, { ...owner, accounts })).value).toEqual({ outcome: "sent", recipients: 1, balance: 10 });
  expect(quote.parse((await capability("offerNotices.quote", { adId: "brigadeiro" }, { ...owner, accounts })).value)).toMatchObject({ balance: 10, refusal: "weekly-limit" });
});

test("two different presses racing in the same week charge once", async () => {
  await seedStore();
  const presses = await Promise.all([crypto.randomUUID(), crypto.randomUUID()].map(key => capability("offerNotices.send", { adId: "bolo", idempotencyKey: key }, { ...owner, accounts })));
  expect(presses.map(press => z.object({ outcome: z.string() }).loose().parse(press.value).outcome).sort()).toEqual(["refused", "sending"]);
  expect((await (await classifiedsDatabase()).prepare("SELECT count(*) AS spends FROM classifieds_point_spends").first())).toEqual({ spends: 1 });
});

test("a press whose delivery never finished is never reported as sent, and after a minute gives its points and week back for another Ad (TDM-069 v1, TDM-095 v1)", async () => {
  await seedStore();
  const database = await classifiedsDatabase();
  const [replayed, abandoned] = [crypto.randomUUID(), crypto.randomUUID()];
  // The rows a request leaves when the Worker stops between recording the spend and finishing delivery.
  for (const key of [replayed, abandoned]) await database.prepare("INSERT INTO classifieds_point_spends (id, business_id, ad_id, points, recipients, spent_at) VALUES (?, 'bolos', 'bolo', 10, 1, ?)").bind(key, now).run();
  const minute = 60 * 1000;

  expect((await capability("offerNotices.send", { adId: "bolo", idempotencyKey: replayed }, { ...owner, accounts, now: now + minute - 1 })).value).toEqual({ outcome: "pending" });
  expect(quote.parse((await capability("offerNotices.quote", { adId: "brigadeiro" }, { ...owner, accounts, now: now + minute - 1 })).value)).toMatchObject({ balance: 0, refusal: "weekly-limit" });

  const undelivered = await capability("offerNotices.send", { adId: "bolo", idempotencyKey: replayed }, { ...owner, accounts, now: now + minute });
  expect(undelivered.value).toEqual({ outcome: "undelivered" });
  expect(undelivered.mails).toEqual([]);
  expect(undelivered.logs!.filter(log => log.event === "business_offer_notice")).toEqual([expect.objectContaining({ severity: "WARNING", outcome: "released", businessId: "bolos", spends: 2 })]);
  expect(quote.parse((await capability("offerNotices.quote", { adId: "bolo" }, { ...owner, accounts, now: now + minute })).value))
    .toEqual({ businessId: "bolos", businessTitle: "Bolos da Ana", adId: "bolo", adTitle: "Bolo de pote", price: 10, balance: 20, recipients: 1, refusal: "already-announced" });
  expect(quote.parse((await capability("offerNotices.quote", { adId: "brigadeiro" }, { ...owner, accounts, now: now + minute })).value).refusal).toBeUndefined();
});

test("the points store is closed with its flag off, to visitors and to other accounts, while a consent already given can still be read and revoked", async () => {
  await seedStore();
  const closed = { ...owner, accounts, pointsStoreReleased: false };
  expect((await capability("offerNotices.quote", { adId: "bolo" }, closed)).error).toBe("AdvertiserProfileAccessError");
  expect((await capability("offerNotices.send", { adId: "bolo", idempotencyKey: crypto.randomUUID() }, closed)).error).toBe("AdvertiserProfileAccessError");
  expect((await capability("offersConsent.change", { granted: true, source: "preferences" }, closed)).error).toBe("AdvertiserProfileAccessError");
  const fanClosed = { ...fan("caio"), pointsStoreReleased: false };
  expect((await capability("offersConsent.mine", null, fanClosed)).value).toEqual({ granted: true });
  expect((await capability("offersConsent.change", { granted: false, source: "preferences" }, fanClosed)).value).toEqual({ granted: false });
  expect((await capability("offersConsent.change", { granted: true, source: "preferences" }, fanClosed)).error).toBe("AdvertiserProfileAccessError");
  expect((await capability("offerNotices.quote", { adId: "bolo" }, { actor: undefined })).error).toBe("AdvertiserProfileAccessError");
  expect((await capability("offerNotices.quote", { adId: "bolo" }, { ...fan("bia"), accounts })).error).toBe("AdvertiserProfileAccessError");

  const { unsubscribe_token: token } = (await (await classifiedsDatabase()).prepare("SELECT unsubscribe_token FROM classifieds_offers_consents WHERE user_id = 'bia'").first<{ unsubscribe_token: string }>())!;
  const revoked = await capability("offersConsent.revoke", { token }, { actor: undefined, pointsStoreReleased: false });
  expect(revoked.value).toEqual({ revoked: true });
  expect(revoked.events).toEqual([{ name: "offers_consent_changed", actorId: "bia", granted: false, source: "email-link" }]);
  expect((await capability("offersConsent.revoke", { token: crypto.randomUUID() }, { actor: undefined })).value).toEqual({ revoked: false });
  expect((await capability("offersConsent.mine", null, fan("bia"))).value).toEqual({ granted: false });
  expect(quote.parse((await capability("offerNotices.quote", { adId: "bolo" }, { ...owner, accounts })).value)).toMatchObject({ recipients: 0, refusal: "no-recipients" });
  expect((await (await classifiedsDatabase()).prepare("SELECT granted, source, changed_at FROM classifieds_offers_consents WHERE user_id = 'bia'").first())).toEqual({ granted: 0, source: "email-link", changed_at: now });
});

test("an Ad or a Business hidden by moderation, even under a withheld notice, gets a neutral refusal that spends nothing", async () => {
  await seedStore();
  const hidden = { hiddenAt: now, rule: "misleading", reason: "Preço falso" };
  const listed = (id: string, profileId: string) => ({ ...ad(id, profileId), body: { ...ad(id, profileId).body, title: "Bolo", slug: "bolo", images: [{ id: "photo", path: `ad-images/${id}/photo.jpg`, order: 0 }], text: "Feito no dia.", categoryId: "category", subcategoryId: "subcategory", publicationState: "published" } });
  const doces = { ...profile("doces"), body: { ...profile("doces").body, moderation: hidden } };
  const hiddenAd = (id: string, moderation: object) => ({ ...listed(id, "bolos"), body: { ...listed(id, "bolos").body, moderation } });
  const seeded = await call({ action: "importRecords", records: [hiddenAd("oculto", hidden), hiddenAd("sigiloso", { ...hidden, noticeWithheld: true }), doces, listed("doce", "doces")] });
  expect(seeded.error, seeded.message).toBeUndefined();
  for (const adId of ["oculto", "sigiloso", "doce"]) {
    expect(quote.parse((await capability("offerNotices.quote", { adId }, { ...owner, accounts })).value)).toMatchObject({ refusal: "unavailable" });
    const sent = await capability("offerNotices.send", { adId, idempotencyKey: crypto.randomUUID() }, { ...owner, accounts });
    expect(sent.value).toEqual({ outcome: "refused", quote: expect.objectContaining({ adId, refusal: "unavailable" }) });
    expect(sent.mails).toEqual([]);
  }
  expect(await (await classifiedsDatabase()).prepare("SELECT count(*) AS spends FROM classifieds_point_spends").first()).toEqual({ spends: 0 });
});

test("the current owner of a claimed Business announces an Ad its earlier owner wrote", async () => {
  await seedStore();
  const listed = { ...ad("antigo", "bolos"), body: { ...ad("antigo", "bolos").body, userId: "former", title: "Bolo", slug: "bolo", images: [{ id: "photo", path: "ad-images/antigo/photo.jpg", order: 0 }], text: "Feito no dia.", categoryId: "category", subcategoryId: "subcategory", publicationState: "published" } };
  const seeded = await call({ action: "importRecords", records: [listed] });
  expect(seeded.error, seeded.message).toBeUndefined();
  expect(quote.parse((await capability("offerNotices.quote", { adId: "antigo" }, { ...owner, accounts })).value)).toMatchObject({ recipients: 1 });
  expect((await capability("offerNotices.quote", { adId: "antigo" }, { ...fan("former"), accounts })).error).toBe("AdvertiserProfileAccessError");
});

test("with the points store on, reactivating the referred Business's Ad credits its referrer at once", async () => {
  const subcategory = { kind: "subcategory", id: "subcategory", namespace: "category", body: { name: "Pães", slug: "paes", order: 1, isActive: true, categoryId: "category" } };
  const paused = { ...ad("pao", "paes"), body: { ...ad("pao", "paes").body, title: "Pão", slug: "pao", images: [{ id: "photo", path: "ad-images/pao/photo.jpg", order: 0 }], text: "Feito no dia.", categoryId: "category", subcategoryId: "subcategory", status: "paused", publicationState: "published" } };
  const paes = { ...profile("paes"), body: { ...profile("paes").body, referredBy: "trilhas", contacts: [{ number: "22999999999", isWhatsapp: true }] } };
  const seeded = await call({ action: "importRecords", records: [category("category"), subcategory, { ...profile("trilhas"), body: { ...profile("trilhas").body, userId: "other" } }, paes, paused] });
  expect(seeded.error, seeded.message).toBeUndefined();
  const credits = async () => (await (await classifiedsDatabase()).prepare("SELECT referrer_id, referred_id FROM classifieds_referral_credits").all()).results;

  const status = async (value: string, released: boolean) => {
    const result = await capability("ads.status", { id: "pao", status: value }, { ...owner, pointsStoreReleased: released });
    expect(result.error, result.message).toBeUndefined();
  };

  await status("active", false);
  expect(await credits()).toEqual([]);
  await status("paused", false);
  await status("active", true);
  expect(await credits()).toEqual([{ referrer_id: "trilhas", referred_id: "paes" }]);
});

test("a referral whose WhatsApp and published Ad never held together earns no permanent credit, even when the reads interleave with the edits", async () => {
  const subcategory = { kind: "subcategory", id: "subcategory", namespace: "category", body: { name: "Pães", slug: "paes", order: 1, isActive: true, categoryId: "category" } };
  const pao = (status: string) => ({ ...ad("pao", "paes"), body: { ...ad("pao", "paes").body, title: "Pão", slug: "pao", images: [{ id: "photo", path: "ad-images/pao/photo.jpg", order: 0 }], text: "Feito no dia.", categoryId: "category", subcategoryId: "subcategory", status, publicationState: "published" } });
  const paes = (isWhatsapp: boolean) => ({ ...profile("paes"), body: { ...profile("paes").body, referredBy: "trilhas", contacts: [{ number: "22999999999", isWhatsapp }] } });
  const seeded = await call({ action: "importRecords", records: [category("category"), subcategory, { ...profile("trilhas"), body: { ...profile("trilhas").body, userId: "other" } }, paes(true), pao("paused")] });
  expect(seeded.error, seeded.message).toBeUndefined();
  const database = await classifiedsDatabase();
  const persistence = createClassifiedsPersistence({ database });
  // Between the Profile read (WhatsApp, Ad paused) and the Ad read, the owner drops WhatsApp and reactivates the Ad.
  let edited = false;
  const interleaved = new Proxy(persistence, { get(target, key, receiver) {
    if (key !== "page") return Reflect.get(target, key, receiver);
    return async (...args: Parameters<typeof persistence.page>) => {
      if (args[0].publiclyVisible && !edited) {
        edited = true;
        const edit = await call({ action: "transaction", records: [paes(false), pao("active")] });
        expect(edit.error, edit.message).toBeUndefined();
      }
      return target.page(...args);
    };
  } });
  const trilhas = profileData((await persistence.read("profile", "trilhas"))!);
  const credits = async () => (await database.prepare("SELECT referred_id FROM classifieds_referral_credits").all()).results;

  const { progress } = createClassifiedsBusinessReferrals(interleaved, database, () => now);
  expect((await progress.assess([trilhas]))[0]).toMatchObject({ validReferrals: 0, points: 0 });
  expect(edited).toBe(true);
  expect(await credits()).toEqual([]);
  expect((await createClassifiedsBusinessReferrals(persistence, database, () => now).progress.assess([trilhas]))[0]).toMatchObject({ validReferrals: 0 });
  expect(await credits()).toEqual([]);
});
