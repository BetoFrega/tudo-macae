import { expect, test } from "vitest";
import { createClassifiedsCapabilities, createClassifiedsPersistence } from "../classifieds";
import { ad, call, capability, category, classifiedsDatabase, now, ownerActor, profile } from "./classifiedsRuntimeHarness";
import { accounts, owner, quote, seedStore } from "./classifiedsRuntimePointsStoreTests";

const day = 24 * 60 * 60 * 1000;

test("a Business that leaves the public catalog after being favorited cannot spend points on a notice in D1 (TDM-096 v1)", async () => {
  await seedStore();
  // The owner removed the last contact: Favoritos and the catalog stop showing the Business.
  await (await classifiedsDatabase()).prepare("UPDATE classifieds_records SET body = json_set(body, '$.contacts', json('[]')) WHERE kind = 'profile' AND id = 'bolos'").run();
  expect(quote.parse((await capability("offerNotices.quote", { adId: "bolo" }, { ...owner, accounts })).value)).toMatchObject({ refusal: "unavailable", recipients: 0 });
  const sent = await capability("offerNotices.send", { adId: "bolo", idempotencyKey: crypto.randomUUID() }, { ...owner, accounts });
  expect(sent.value).toMatchObject({ outcome: "refused", quote: { refusal: "unavailable" } });
  expect(sent.mails).toEqual([]);
  expect(await (await classifiedsDatabase()).prepare("SELECT count(*) AS spends FROM classifieds_point_spends").first()).toEqual({ spends: 0 });
});

test("a notice announces only an Ad published in the last 7 days, and each Ad once, in D1 (TDM-094 v1, TDM-095 v1)", async () => {
  await seedStore();
  const database = await classifiedsDatabase();
  // "bolo" was announced 8 days ago: the week is open again, the Ad is not new news.
  await database.prepare("INSERT INTO classifieds_point_spends (id, business_id, ad_id, points, recipients, spent_at, delivered_at) VALUES ('earlier', 'bolos', 'bolo', 10, 1, ?1, ?1)").bind(now - 8 * day).run();
  const again = await capability("offerNotices.send", { adId: "bolo", idempotencyKey: crypto.randomUUID() }, { ...owner, accounts });
  expect(again.value).toMatchObject({ outcome: "refused", quote: { refusal: "already-announced" } });
  expect(again.mails).toEqual([]);
  // "brigadeiro" was published 8 days ago.
  await database.prepare("UPDATE classifieds_records SET body = json_set(body, '$.publishedAt', ?) WHERE kind = 'ad' AND id = 'brigadeiro'").bind(now - 8 * day).run();
  expect(quote.parse((await capability("offerNotices.quote", { adId: "brigadeiro" }, { ...owner, accounts })).value)).toMatchObject({ refusal: "not-new" });
  expect(await database.prepare("SELECT count(*) AS spends FROM classifieds_point_spends").first()).toEqual({ spends: 1 });
});

test("an activation followed by a pause before the referral is assessed still credits the referrer for good, in D1 (TDM-028 v1)", async () => {
  const subcategory = { kind: "subcategory", id: "subcategory", namespace: "category", body: { name: "Pães", slug: "paes", order: 1, isActive: true, categoryId: "category" } };
  const pao = (status: string) => ({ ...ad("pao", "paes"), body: { ...ad("pao", "paes").body, title: "Pão", slug: "pao", images: [{ id: "photo", path: "ad-images/pao/photo.jpg", order: 0 }], text: "Feito no dia.", categoryId: "category", subcategoryId: "subcategory", status, publicationState: "published" } });
  const paes = { ...profile("paes"), body: { ...profile("paes").body, referredBy: "trilhas", contacts: [{ number: "22999999999", isWhatsapp: true }] } };
  const seeded = await call({ action: "importRecords", records: [category("category"), subcategory, { ...profile("trilhas"), body: { ...profile("trilhas").body, userId: "other" } }, paes, pao("paused")] });
  expect(seeded.error, seeded.message).toBeUndefined();
  const database = await classifiedsDatabase();
  const persistence = createClassifiedsPersistence({ database });
  // The owner pauses the Ad again after the activation committed and before the referral reads the Ads.
  let paused = false;
  const held = new Proxy(persistence, { get(target, key, receiver) {
    if (key !== "page") return Reflect.get(target, key, receiver);
    return async (...args: Parameters<typeof persistence.page>) => {
      if (args[0].profileIds && !paused) {
        paused = true;
        const pause = await call({ action: "transaction", records: [pao("paused")] });
        expect(pause.error, pause.message).toBeUndefined();
      }
      return target.page(...args);
    };
  } });
  const titular = createClassifiedsCapabilities({ persistence: held, database, actor: ownerActor, correlationId: crypto.randomUUID(), now: () => now, offeringFlag: async () => "enabled" as const, pointsStoreReleased: async () => true });
  await titular.write("ads.status", { id: "pao", status: "active" });
  expect(paused).toBe(true);
  expect((await database.prepare("SELECT referrer_id, referred_id FROM classifieds_referral_credits").all()).results).toEqual([{ referrer_id: "trilhas", referred_id: "paes" }]);
});

/** "paes", referred by "trilhas" and with WhatsApp; `titular` acts as its owner, and `afterWrite` runs once, before the referral reads the Ads. */
async function referredBakery(afterWrite: (database: D1Database) => Promise<unknown>) {
  const subcategory = { kind: "subcategory", id: "subcategory", namespace: "category", body: { name: "Pães", slug: "paes", order: 1, isActive: true, categoryId: "category" } };
  const paes = { ...profile("paes"), body: { ...profile("paes").body, referredBy: "trilhas", contacts: [{ number: "22999999999", isWhatsapp: true }] } };
  const seeded = await call({ action: "importRecords", records: [category("category"), subcategory, { ...profile("trilhas"), body: { ...profile("trilhas").body, userId: "other" } }, paes] });
  expect(seeded.error, seeded.message).toBeUndefined();
  const database = await classifiedsDatabase();
  const persistence = createClassifiedsPersistence({ database });
  let ran = false;
  const held = new Proxy(persistence, { get(target, key, receiver) {
    if (key !== "page") return Reflect.get(target, key, receiver);
    return async (...args: Parameters<typeof persistence.page>) => {
      if (args[0].profileIds && !ran) {
        ran = true;
        await afterWrite(database);
      }
      return target.page(...args);
    };
  } });
  const titular = createClassifiedsCapabilities({ persistence: held, database, actor: ownerActor, correlationId: crypto.randomUUID(), now: () => now, offeringFlag: async () => "enabled" as const, pointsStoreReleased: async () => true });
  const credits = async () => (await database.prepare("SELECT referrer_id, referred_id FROM classifieds_referral_credits").all()).results;
  return { titular, credits };
}

test("an Ad created and paused before the referral is assessed still credits the referrer, in D1 (TDM-028 v1)", async () => {
  const { titular, credits } = await referredBakery(database => database.prepare("UPDATE classifieds_records SET body = json_set(body, '$.status', 'paused') WHERE kind = 'ad' AND id = 'novo'").run());
  await titular.write("ads.create", { id: "novo", title: "Pão", text: "Feito no dia.", categoryId: "category", subcategoryId: "subcategory", advertiserProfileId: "paes" });
  expect(await credits()).toEqual([{ referrer_id: "trilhas", referred_id: "paes" }]);
});

test("a publish repeated for an Ad already published proves no activation, so a paused one credits nobody, in D1 (TDM-028 v1)", async () => {
  const { titular, credits } = await referredBakery(database => database.prepare("UPDATE classifieds_records SET body = json_set(body, '$.status', 'paused') WHERE kind = 'ad' AND id = 'pao'").run());
  const stored = ad("pao", "paes");
  expect((await call({ action: "importRecords", records: [{ ...stored, body: { ...stored.body, text: "Feito no dia.", categoryId: "category", subcategoryId: "subcategory", images: [], publicationState: "published" } }] })).error).toBeUndefined();
  await titular.write("publications.publish", { id: "pao" });
  expect(await credits()).toEqual([]);
});
