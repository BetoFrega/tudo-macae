import { strict as assert } from "node:assert";
import type { createBusinessReferralInvites } from "../businessReferral";
export async function run(module: { createBusinessReferralInvites: typeof createBusinessReferralInvites }) {
  const business = { id: "trilhas-01", title: "Trilhas do Sana" };
  const invites = module.createBusinessReferralInvites({
    programVisible: async () => true,
    publicBusiness: async id => (id === business.id ? business : null),
    viewer: async () => ({ signedIn: false, profileIds: [] }),
  });
  assert.deepEqual(await invites.linkedReferrer("trilhas-01"), business);
  assert.deepEqual(await invites.forArrival({ link: "trilhas-01", kept: undefined }), { referrerTitle: "Trilhas do Sana", signedIn: false });
}
