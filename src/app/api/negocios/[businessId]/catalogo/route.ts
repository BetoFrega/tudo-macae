import { offeringCatalog, offeringCatalogAvailable } from "@/packages/classifieds-api/offerings";

export async function GET(_request: Request, { params }: { params: Promise<{ businessId: string }> }) {
  const { businessId } = await params;
  const headers = { "Cache-Control": "private, no-store, max-age=0", "CDN-Cache-Control": "no-store" };
  try {
    const catalog = await offeringCatalog.readPublic(businessId);
    if (catalog) return Response.json(catalog, { headers });
    // An open page drops the catalog on 404, so an unanswered flag must not read as a withdrawal.
    const status = await offeringCatalogAvailable(businessId) === "unavailable" ? 503 : 404;
    return Response.json(null, { status, headers });
  }
  catch { return Response.json(null, { status: 503, headers }); }
}
