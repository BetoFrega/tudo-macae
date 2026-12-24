import type { OfferedWhatsappClaim } from "@tudomacae/advertiser-identity/businessClaimWhatsapp";

/** Reads the open request over HTTP, because the page repeats this read while it waits. */
export async function readWhatsappClaimFromBrowser(businessId: string, signal: AbortSignal): Promise<OfferedWhatsappClaim> {
  const response = await fetch(`/api/negocios/${encodeURIComponent(businessId)}/pedido-whatsapp`, { cache: "no-store", credentials: "same-origin", signal });
  if (!response.ok) throw new Error("WhatsApp claim status request failed");
  return response.json() as Promise<OfferedWhatsappClaim>;
}
