import { isPublicAdProfileId } from "@tudomacae/ads/publicDiscovery";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { operationalContext } from "@/lib/operationalContext";
import { businessClaims } from "@/packages/classifieds-api/businessClaims";

const headers = { "Cache-Control": "private, no-store", "Vary": "Cookie" };

/** The submission that opened the request which gave this account the Business; null when it does not own the page or received it another way. */
async function approvedOwnRequest(businessId: string) {
  const { owner, claim } = await businessClaims.readOwn(businessId);
  return owner && claim?.status === "approved" ? claim.operationId ?? null : null;
}

/** Lets a browser that keeps a draft check that it belongs to the request that gave this account the page. */
export async function GET(_request: Request, { params }: { params: Promise<{ businessId: string }> }) {
  const { businessId } = await params;
  if (!isPublicAdProfileId(businessId)) return Response.json({ request: null }, { status: 404, headers });
  try {
    if (!await getCurrentUser()) return Response.json({ request: null }, { status: 401, headers });
    return Response.json({ request: await approvedOwnRequest(businessId) }, { headers });
  }
  catch (error) {
    console.error(JSON.stringify({
      severity: "ERROR",
      event: "business_claim_draft_recovery",
      ...operationalContext(),
      route: "/api/negocios/[businessId]/pedido-aprovado",
      outcome: "omitted",
      businessId,
      failure: error instanceof Error ? error.name : "unknown",
    }));
    return Response.json({ request: null }, { status: 503, headers });
  }
}
