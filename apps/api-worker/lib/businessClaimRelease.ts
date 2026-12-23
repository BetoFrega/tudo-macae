interface FlagshipBinding {
  getBooleanDetails(flagKey: string, defaultValue: boolean): Promise<{ value: boolean; errorCode?: string }>;
}

/** Same Flagship flags the web Worker reads; a missing binding or an evaluation error keeps the feature closed. */
async function flagReleased(flags: FlagshipBinding | undefined, flagKey: string): Promise<boolean> {
  if (!flags) return false;
  const details = await flags.getBooleanDetails(flagKey, false);
  return !details.errorCode && details.value === true;
}

/** Photos as proof. */
export const businessClaimPhotosReleased = (flags: FlagshipBinding | undefined) => flagReleased(flags, "business-claim-photo");

/** Contesting a Business a claim already transferred. */
export const businessClaimContestsReleased = (flags: FlagshipBinding | undefined) => flagReleased(flags, "business-claim-contest");

export const businessInvitationsReleased = (flags: FlagshipBinding | undefined) => flagReleased(flags, "business-invitation-email");

/** The single reminder after a delivered invitation offers photo proof to owners without a CNPJ, so it also needs photos released. */
export async function businessInvitationRemindersReleased(flags: FlagshipBinding | undefined): Promise<boolean> {
  return await businessClaimPhotosReleased(flags) && await flagReleased(flags, "business-invitation-reminder-email");
}
