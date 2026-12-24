import { cookies } from "next/headers";
import { cache } from "react";
import { createBusinessReferralInvites, referralParameter } from "@tudomacae/advertiser-identity/businessReferral";
import { ClassifiedsRequestError } from "@tudomacae/classifieds-client/protocol";
import { requestCorrelationId } from "@tudomacae/www-origin-routing/contract";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { businessReferralProgramVisible } from "@/integrations/advertiser-identity/businessReferralVisibility";
import { publicImageRuntimeContext } from "@/integrations/public-images/runtimeContext";
import { getBusinessUseCase, getUserAdvertiserProfilesUseCase } from "@/packages/classifieds-api";

/** The catalog stays up without the invite; a failure the Worker logged is not logged twice. */
async function readOrNull<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  }
  catch (error) {
    if (!(error instanceof ClassifiedsRequestError && error.serverReportedFailure)) {
      console.error(JSON.stringify({
        event: "business.referral_invite.read_failed", ...publicImageRuntimeContext(), outcome: "failed",
        cause: error instanceof ClassifiedsRequestError ? error.code : "unexpected",
        correlationId: failureCorrelationId(error) ?? crypto.randomUUID(),
        route: "/negocios",
      }));
    }
    return null;
  }
}

function failureCorrelationId(error: unknown) {
  if (error instanceof ClassifiedsRequestError) return error.requestId;
  if (!(error instanceof Error) || !("authenticationCorrelationId" in error)) return undefined;
  return requestCorrelationId(typeof error.authenticationCorrelationId === "string" ? error.authenticationCorrelationId : undefined);
}

const invites = createBusinessReferralInvites({
  programVisible: businessReferralProgramVisible,
  /** One read per request: metadata and the page body share it. */
  publicBusiness: cache((id: string) => readOrNull(() => getBusinessUseCase({ id }))),
  viewer: () => readOrNull(async () => {
    const user = await getCurrentUser();
    const profiles = user ? await getUserAdvertiserProfilesUseCase(user.uid) : [];
    return { signedIn: user !== null, profileIds: profiles.map(profile => profile.id) };
  }),
});

export const readLinkedReferrer = invites.linkedReferrer;

export async function readReferralInvite(link: unknown) {
  return invites.forArrival({ link, kept: (await cookies()).get(referralParameter)?.value });
}
