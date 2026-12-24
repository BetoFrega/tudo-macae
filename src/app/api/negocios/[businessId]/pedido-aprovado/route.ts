import { isPublicAdProfileId } from "@tudomacae/ads/publicDiscovery";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { approvedOwnRequest, reportDraftRecoveryFailure } from "@/integrations/advertiser-identity/approvedOwnRequest";

const headers = { "Cache-Control": "private, no-store", "Vary": "Cookie" };

/** Lets the edit form check that a draft kept in the browser belongs to the request that gave this account the page. */
export async function GET(_request: Request, { params }: { params: Promise<{ businessId: string }> }) {
  const { businessId } = await params;
  if (!isPublicAdProfileId(businessId)) return Response.json({ request: null }, { status: 404, headers });
  try {
    if (!await getCurrentUser()) return Response.json({ request: null }, { status: 401, headers });
    return Response.json({ request: await approvedOwnRequest(businessId) }, { headers });
  }
  catch (error) {
    reportDraftRecoveryFailure("/api/negocios/[businessId]/pedido-aprovado", businessId, error);
    return Response.json({ request: null }, { status: 503, headers });
  }
}
