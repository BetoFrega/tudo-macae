import type { createWhatsappBusinessClaims, WhatsappClaimRequest, WhatsappClaimState } from "../businessClaimWhatsapp";

export async function run(module: {
  createWhatsappBusinessClaims: typeof createWhatsappBusinessClaims;
}) {
  let request: WhatsappClaimRequest | null = null;
  const state = (): WhatsappClaimState => ({
    request, ledger: { revision: 0, claims: [] }, published: true, whatsapps: ["22999990000"],
    business: { title: "Negócio", claimable: true, phones: ["22999990000"] },
  });
  const claims = module.createWhatsappBusinessClaims({
    store: {
      readRequest: async () => request,
      read: async () => state(),
      transact: async (_id, _reference, change) => {
        const result = await change(state(), async () => false);
        if (result) ({ request } = result);
      },
    },
    account: async () => ({ email: "owner@example.test" }),
    now: () => 1000, newId: () => "00000001", digest: () => "0123456789abcdef", observe: () => {}, notify: async () => {},
  });
  const actor = { id: "owner", admin: false, email: "owner@example.test", emailVerified: true };
  const view = await claims.start({ businessId: "business", actor });
  await claims.readOwn({ businessId: "business", actor });
  if (view.request?.status === "waiting") await claims.receive({ text: view.request.message, sender: "5522999990000" });
}
