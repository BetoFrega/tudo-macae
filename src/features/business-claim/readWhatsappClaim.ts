import type { OfferedWhatsappClaim } from "@tudomacae/advertiser-identity/businessClaimWhatsapp";

/** `accountId` is the account the answer is about. */
export type OwnWhatsappClaim = { accountId: string; claim: OfferedWhatsappClaim };

/** The session ended, so repeating the read cannot help. */
export class SignedOut extends Error {}

/** Reads the open request over HTTP, because the page repeats this read while it waits. */
export async function readWhatsappClaimFromBrowser(businessId: string, signal: AbortSignal): Promise<OwnWhatsappClaim> {
  const response = await fetch(`/api/negocios/${encodeURIComponent(businessId)}/pedido-whatsapp`, { cache: "no-store", credentials: "same-origin", signal });
  if (response.status === 401) throw new SignedOut("The session ended");
  if (!response.ok) throw new Error("WhatsApp claim status request failed");
  return response.json() as Promise<OwnWhatsappClaim>;
}
