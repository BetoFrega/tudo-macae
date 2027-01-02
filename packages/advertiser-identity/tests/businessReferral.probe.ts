import { strict as assert } from "node:assert";
import type { createBusinessReferralProgress } from "../businessReferral";
export async function run(module: { createBusinessReferralProgress: typeof createBusinessReferralProgress }) {
  const business = { id: "business", title: "Negócio", userId: "owner", description: "", contacts: [{ number: "22999999999", isWhatsapp: true }], createdAt: 1, updatedAt: 1 };
  const progress = module.createBusinessReferralProgress({ now: () => 1, store: {
    referredBusinesses: async () => [{ profile: { ...business, id: "referred", referredBy: "business" }, version: "1" }],
    referredBusiness: async () => null,
    withPublishedAd: async ids => new Set(ids),
    withPublicAd: async ids => new Set(ids),
    credit: async ({ referred }) => new Map([["business", referred.length]]),
    spentPoints: async () => new Map(),
  } });
  assert.equal((await progress.assess([business]))[0]?.points, 10);
}
