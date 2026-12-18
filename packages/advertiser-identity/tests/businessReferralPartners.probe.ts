import { strict as assert } from "node:assert";
import type { createBusinessReferralPartners } from "../businessReferral";
export async function run(module: { createBusinessReferralPartners: typeof createBusinessReferralPartners }) {
  const business = { id: "business", title: "Negócio", userId: "owner", description: "", contacts: [{ number: "22999999999", isWhatsapp: true }], activityAreas: [{ categoryId: "c", subcategoryId: "s" }], createdAt: 1, updatedAt: 1 };
  const partners = module.createBusinessReferralPartners({
    store: { getById: async id => (id === business.id ? business : null), newestReferred: async () => [{ ...business, id: "referred", referredBy: "business" }] },
    activityAreas: { isActive: async () => true },
  });
  assert.deepEqual(await partners.read({ id: "business" }), { referred: [{ id: "referred", title: "Negócio" }] });
}
