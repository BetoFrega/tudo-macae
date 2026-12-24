import { operationalContext } from "@/lib/operationalContext";
import { businessClaims } from "@/packages/classifieds-api/businessClaims";

/**
 * Whether this account holds the Business through its own approved claim. Only then may the draft kept in the browser come back:
 * an account that received the page another way did not ask for it with that draft. Unknown, the page opens without the draft, which stays in the browser.
 */
export async function ownedByApprovedClaim(businessId: string) {
  try {
    const { owner, claim } = await businessClaims.readOwn(businessId);
    return owner && claim?.status === "approved";
  }
  catch (error) {
    console.error(JSON.stringify({
      severity: "ERROR",
      event: "business_claim_draft_recovery",
      ...operationalContext(),
      outcome: "omitted",
      businessId,
      failure: error instanceof Error ? error.name : "unknown",
    }));
    return false;
  }
}
