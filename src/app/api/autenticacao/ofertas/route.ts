import { businessPointsStoreVisible } from "@/integrations/advertiser-identity/businessPointsStoreVisibility";

/** Whether signup offers the opt-in to offers by e-mail; the sign-up form reads it when it opens. */
export async function GET() {
  return Response.json({ offered: await businessPointsStoreVisible() }, { headers: { "Cache-Control": "no-store" } });
}
