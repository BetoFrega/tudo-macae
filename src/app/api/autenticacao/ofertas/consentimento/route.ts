import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { offersConsent } from "@/packages/classifieds-api/businessOfferNotices";

/** Whether the signed-in account consented to offers; the account menu reads it while the points store is closed. */
export async function GET() {
  const headers = { "Cache-Control": "private, no-store" };
  if (!await getCurrentUser()) return Response.json({ granted: false }, { headers });
  return Response.json({ granted: (await offersConsent.mine()).granted }, { headers });
}
