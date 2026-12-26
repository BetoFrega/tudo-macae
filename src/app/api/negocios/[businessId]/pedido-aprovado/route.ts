import { isPublicAdProfileId } from "@tudomacae/ads/publicDiscovery";
import { accountStatusHeaders, reportAccountStatusFailure } from "@/features/authentication/accountStatusHttp";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { businessClaims } from "@/packages/classifieds-api/businessClaims";

/** The submission that opened the request which gave this account the Business; null when it does not own the page or received it another way. */
async function approvedOwnRequest(businessId: string) {
  const { owner, claim } = await businessClaims.readOwn(businessId);
  return owner && claim?.status === "approved" ? claim.operationId ?? null : null;
}

/** Lets a browser that keeps a draft check that it belongs to the request that gave this account the page. */
export async function GET(_request: Request, { params }: { params: Promise<{ businessId: string }> }) {
  const requestId = crypto.randomUUID();
  const headers = accountStatusHeaders(requestId);
  const { businessId } = await params;
  if (!isPublicAdProfileId(businessId)) return Response.json({ request: null }, { status: 404, headers });
  try {
    if (!await getCurrentUser()) return Response.json({ request: null }, { status: 401, headers });
    return Response.json({ request: await approvedOwnRequest(businessId) }, { headers });
  }
  catch (error) {
    reportAccountStatusFailure("business_claim_draft_recovery", "/api/negocios/[businessId]/pedido-aprovado", requestId, error);
    return Response.json({ request: null }, { status: 503, headers });
  }
}
