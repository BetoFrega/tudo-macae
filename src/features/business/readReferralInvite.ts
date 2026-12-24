import { cookies } from "next/headers";
import { cache } from "react";
import type { BusinessPublicData } from "@tudomacae/advertiser-identity/business";
import { referralParameter, referrerIdFrom } from "@tudomacae/advertiser-identity/businessReferral";
import { ClassifiedsRequestError } from "@tudomacae/classifieds-client/protocol";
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
        correlationId: error instanceof ClassifiedsRequestError ? error.requestId : crypto.randomUUID(),
        route: "/negocios",
      }));
    }
    return null;
  }
}

/** One read per request: metadata and the page body share it. */
const readInvitingBusiness = cache((id: string) => readOrNull(() => getBusinessUseCase({ id })));

/** The public Business named by the link itself. Link previews use it because their readers send no cookies. */
export async function readLinkedReferrer(linkValue: unknown): Promise<BusinessPublicData | null> {
  const id = referrerIdFrom(linkValue);
  if (!id || !await businessReferralProgramVisible()) return null;
  return readInvitingBusiness(id);
}

/** The Business this browser already keeps wins over a valid link, as in the proxy. */
async function readKeptReferrer(linkValue: unknown) {
  const linked = await readLinkedReferrer(linkValue);
  const kept = (await cookies()).get(referralParameter)?.value;
  if (!linked || kept === undefined || kept === linked.id) return linked;
  return readLinkedReferrer(kept);
}

/** Names the Business that will receive the referral. A person's own Business never does, so its owner sees no invite. */
export async function readReferralInvite(linkValue: unknown): Promise<{ referrerTitle: string; signedIn: boolean } | null> {
  const referrer = await readKeptReferrer(linkValue);
  if (!referrer) return null;
  const viewer = await readOrNull(async () => {
    const user = await getCurrentUser();
    return { signedIn: user !== null, profiles: user ? await getUserAdvertiserProfilesUseCase(user.uid) : [] };
  });
  if (!viewer || viewer.profiles.some(profile => profile.id === referrer.id)) return null;
  return { referrerTitle: referrer.title, signedIn: viewer.signedIn };
}
