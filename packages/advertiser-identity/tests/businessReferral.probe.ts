import { strict as assert } from "node:assert";
import type { createBusinessReferralProgress } from "../businessReferral";
export async function run(module: { createBusinessReferralProgress: typeof createBusinessReferralProgress }) {
  const business = { id: "business", title: "Negócio", userId: "owner", description: "", contacts: [{ number: "22999999999", isWhatsapp: true }], createdAt: 1, updatedAt: 1 };
  const progress = module.createBusinessReferralProgress({ store: {
    referredBusinesses: async () => [{ ...business, id: "referred", referredBy: "business" }],
    hasPublishedAd: async () => true,
    referredWithPublishedAd: async () => new Set(["referred"]),
  } });
  assert.equal((await progress.assess([business]))[0]?.points, 10);
}
