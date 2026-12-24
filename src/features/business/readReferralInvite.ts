import { cookies } from "next/headers";
import { cache } from "react";
import type { BusinessPublicData } from "@tudomacae/advertiser-identity/business";
import { referralParameter, referrerIdFrom } from "@tudomacae/advertiser-identity/businessReferral";
import { ClassifiedsRequestError } from "@tudomacae/classifieds-client/protocol";
import { businessReferralProgramVisible } from "@/integrations/advertiser-identity/businessReferralVisibility";
import { publicImageRuntimeContext } from "@/integrations/public-images/runtimeContext";
import { getBusinessUseCase } from "@/packages/classifieds-api";

/** One read per request: metadata and the page body share it. */
const readInvitingBusiness = cache(async (id: string): Promise<BusinessPublicData | null> => {
  try {
    return await getBusinessUseCase({ id });
  }
  catch (error) {
    // The catalog stays up without the invite; a failure the Worker logged is not logged twice.
    if (!(error instanceof ClassifiedsRequestError && error.serverReportedFailure)) {
      console.error(JSON.stringify({
        event: "business.referral_invite.read_failed", ...publicImageRuntimeContext(), outcome: "failed",
        cause: error instanceof ClassifiedsRequestError ? error.code : "unexpected",
        correlationId: error instanceof ClassifiedsRequestError ? error.requestId : crypto.randomUUID(),
        route: "/negocios",
      }));
    }
    return null;
  }
});

/** The public Business named by the link itself. Link previews use it because their readers send no cookies. */
export async function readLinkedReferrer(linkValue: unknown): Promise<BusinessPublicData | null> {
  const id = referrerIdFrom(linkValue);
  if (!id || !await businessReferralProgramVisible()) return null;
  return readInvitingBusiness(id);
}

/** The Business that will receive the referral: the one this browser already keeps wins over a valid link. */
export async function readCreditedReferrer(linkValue: unknown): Promise<BusinessPublicData | null> {
  const linked = await readLinkedReferrer(linkValue);
  const kept = (await cookies()).get(referralParameter)?.value;
  if (!linked || kept === undefined || kept === linked.id) return linked;
  return readLinkedReferrer(kept);
}
