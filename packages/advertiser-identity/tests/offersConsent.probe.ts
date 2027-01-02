import { strict as assert } from "node:assert";
import type { createOffersConsent } from "../offersConsent";
export async function run(module: { createOffersConsent: typeof createOffersConsent }) {
  let stored: Parameters<Parameters<typeof createOffersConsent>[0]["store"]["save"]>[0] | null = null;
  const consent = module.createOffersConsent({ now: () => 1, newToken: () => "token", store: {
    read: async () => stored,
    save: async (value) => { stored = value; },
    revokeByToken: async ({ token }) => (token === stored?.unsubscribeToken ? stored.userId : null),
  } });
  assert.deepEqual(await consent.change({ userId: "fan", granted: true, source: "preferences" }), { granted: true });
  assert.deepEqual(await consent.read({ userId: "fan" }), { granted: true });
  assert.deepEqual(await consent.revoke({ token: "token" }), { revoked: true, userId: "fan" });
}
