import { strict as assert } from "node:assert";
import type { createBusinessOfferNotices } from "../businessOfferNotice";
export async function run(module: { createBusinessOfferNotices: typeof createBusinessOfferNotices }) {
  const business = { id: "business", title: "Negócio", userId: "owner", description: "", contacts: [{ number: "22999990000", isWhatsapp: true }], activityAreas: [{ categoryId: "c", subcategoryId: "s" }], createdAt: 1, updatedAt: 1 };
  const ad = { id: "ad", title: "Anúncio", slug: "anuncio", businessId: "business", published: true, hidden: false, publishedAt: 1 };
  const sent: string[] = [];
  const notices = module.createBusinessOfferNotices({
    now: () => 1,
    activityAreas: { isActive: async () => true },
    progress: { assess: async () => [{ businessId: "business", hasWhatsapp: true, hasPublishedAd: true, validReferrals: 1, points: 10, balance: 10 }] },
    deliver: async (message) => {
      sent.push(message.to);
      return "accepted" as const;
    },
    afterResponse: async (delivery) => {
      await delivery;
    },
    released: () => {},
    store: {
      ad: async () => ad,
      business: async () => business,
      confirmedAddress: async () => "owner@example.test",
      favoriters: async () => [{ userId: "fan", email: "fan@example.test", emailVerified: true, consent: { granted: true, unsubscribeToken: "t" } }],
      lastSpentAt: async () => undefined,
      announced: async () => false,
      findSpend: async () => null,
      spend: async () => true,
      refund: async () => undefined,
      finish: async () => undefined,
      releaseUnfinished: async () => 0,
    },
  });
  assert.equal((await notices.quote({ adId: "ad", ownerId: "owner" })).recipients, 1);
  assert.equal((await notices.send({ adId: "ad", ownerId: "owner", idempotencyKey: "k" })).outcome, "sending");
  assert.deepEqual(sent, ["fan@example.test", "owner@example.test"]);
}
