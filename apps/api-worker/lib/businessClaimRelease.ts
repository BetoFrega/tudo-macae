interface FlagshipBinding {
  getBooleanDetails(flagKey: string, defaultValue: boolean): Promise<{ value: boolean; errorCode?: string }>;
}

/** Same Flagship flag the web Worker reads; a missing binding or an evaluation error keeps new claims closed. */
export async function businessClaimReleased(flags: FlagshipBinding | undefined): Promise<boolean> {
  if (!flags) return false;
  const details = await flags.getBooleanDetails("business-claim", false);
  return !details.errorCode && details.value === true;
}

/** A later release inside the claim: on only while the claim itself is released too. */
async function releasedInsideClaim(flags: FlagshipBinding | undefined, flagKey: string): Promise<boolean> {
  if (!flags || !(await businessClaimReleased(flags))) return false;
  const details = await flags.getBooleanDetails(flagKey, false);
  return !details.errorCode && details.value === true;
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
