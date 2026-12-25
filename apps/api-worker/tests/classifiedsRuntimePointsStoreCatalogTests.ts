import { expect, test } from "vitest";
import { capability, classifiedsDatabase } from "./classifiedsRuntimeHarness";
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
