import { flagReleased, type FlagshipBinding } from "./flagRelease";

export const businessClaimReleased = (flags: FlagshipBinding | undefined) => flagReleased(flags, "business-claim");

/** A later release inside the claim: on only while the claim itself is released too. */
async function releasedInsideClaim(flags: FlagshipBinding | undefined, flagKey: string): Promise<boolean> {
  return await businessClaimReleased(flags) && await flagReleased(flags, flagKey);
}

/** Photos as proof. */
export const businessClaimPhotosReleased = (flags: FlagshipBinding | undefined) => releasedInsideClaim(flags, "business-claim-photo");

/** Contesting a Business a claim already transferred. */
export const businessClaimContestsReleased = (flags: FlagshipBinding | undefined) => releasedInsideClaim(flags, "business-claim-contest");

/** Invitations link to the claim page. */
export const businessInvitationsReleased = (flags: FlagshipBinding | undefined) => releasedInsideClaim(flags, "business-invitation-email");

/** The single reminder after a delivered invitation offers photo proof to owners without a CNPJ, so it also needs photos released. */
export async function businessInvitationRemindersReleased(flags: FlagshipBinding | undefined): Promise<boolean> {
  return await businessClaimPhotosReleased(flags) && await releasedInsideClaim(flags, "business-invitation-reminder-email");
}
