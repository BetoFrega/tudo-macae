import { expect, test } from "vitest";
import { capability, classifiedsDatabase, now } from "./classifiedsRuntimeHarness";

const day = 24 * 60 * 60 * 1000;
import { accounts, owner, quote, seedStore } from "./classifiedsRuntimePointsStoreTests";

test("a Business that leaves the public catalog after being favorited cannot spend points on a notice in D1", async () => {
  await seedStore();
  // The owner removed the last contact: Favoritos and the catalog stop showing the Business.
  await (await classifiedsDatabase()).prepare("UPDATE classifieds_records SET body = json_set(body, '$.contacts', json('[]')) WHERE kind = 'profile' AND id = 'bolos'").run();
  expect(quote.parse((await capability("offerNotices.quote", { adId: "bolo" }, { ...owner, accounts })).value)).toMatchObject({ refusal: "unavailable", recipients: 0 });
  const sent = await capability("offerNotices.send", { adId: "bolo", idempotencyKey: crypto.randomUUID() }, { ...owner, accounts });
  expect(sent.value).toMatchObject({ outcome: "refused", quote: { refusal: "unavailable" } });
  expect(sent.mails).toEqual([]);
  expect(await (await classifiedsDatabase()).prepare("SELECT count(*) AS spends FROM classifieds_point_spends").first()).toEqual({ spends: 0 });
});

test("a notice announces only an Ad published in the last 7 days, and each Ad once, in D1 (#709)", async () => {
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
