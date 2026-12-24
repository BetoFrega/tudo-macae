import { businessClaims } from "@/packages/classifieds-api/businessClaims";
import { operationalContext } from "@/lib/operationalContext";

/** When this account sent the request that gave it the Business; null when it does not own the page or received it another way. */
export async function approvedOwnRequest(businessId: string) {
  const { owner, claim } = await businessClaims.readOwn(businessId);
  return owner && claim?.status === "approved" ? claim.submittedAt : null;
}

export function reportDraftRecoveryFailure(route: string, businessId: string, error: unknown) {
  console.error(JSON.stringify({
    severity: "ERROR",
    event: "business_claim_draft_recovery",
    ...operationalContext(),
    route,
    outcome: "omitted",
    businessId,
    failure: error instanceof Error ? error.name : "unknown",
  }));
}
