import { expect, test } from "vitest";
import { createClassifiedsPersistence } from "../classifieds";
import { createClassifiedsOfferNoticeStore } from "../lib/db/classifiedsOfferNotices";
import { classifiedsDatabase } from "./classifiedsRuntimeHarness";

// The notice takes the first 100 eligible favoriters, so a fresh order per read is what draws them.
test("favoriters come back in a drawn order, so a notice above its limit does not always reach the same people (TDM-060 v1)", async () => {
  const fans = ["ana", "bia", "caio", "duda", "edu", "fabi"];
  const database = await classifiedsDatabase();
  await database.batch(fans.map(uid => database.prepare("INSERT INTO classifieds_favorites (user_id, profile_id, created_at) VALUES (?, 'bolos', 0)").bind(uid)));
  const store = createClassifiedsOfferNoticeStore({ persistence: createClassifiedsPersistence({ database }), database, accounts: async () => new Map() });

  const orders = new Set<string>();
  for (let read = 0; read < 10; read++) {
    const favoriters = (await store.favoriters("bolos")).map(candidate => candidate.userId);
    expect([...favoriters].sort()).toEqual(fans);
    orders.add(favoriters.join());
  }
  expect(orders.size).toBeGreaterThan(1);
});
