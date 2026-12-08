interface FlagshipBinding {
  getBooleanDetails(flagKey: string, defaultValue: boolean): Promise<{ value: boolean; errorCode?: string }>;
}

/** Same Flagship flag the web Worker reads; a missing binding or an evaluation error keeps new claims closed. */
export async function businessClaimReleased(flags: FlagshipBinding | undefined): Promise<boolean> {
  if (!flags) return false;
  const details = await flags.getBooleanDetails("business-claim", false);
  return !details.errorCode && details.value === true;
}

/** Photos as proof are a later release inside the claim; they need the claim itself released too. */
export async function businessClaimPhotosReleased(flags: FlagshipBinding | undefined): Promise<boolean> {
  if (!flags || !(await businessClaimReleased(flags))) return false;
  const details = await flags.getBooleanDetails("business-claim-photo", false);
  return !details.errorCode && details.value === true;
}

/** Contesting a Business a claim already transferred is a later release inside the claim; it needs the claim released too. */
export async function businessClaimContestsReleased(flags: FlagshipBinding | undefined): Promise<boolean> {
  if (!flags || !(await businessClaimReleased(flags))) return false;
  const details = await flags.getBooleanDetails("business-claim-contest", false);
  return !details.errorCode && details.value === true;
}

/** Invitations link to the claim page, so they go out only while claims are released too. */
export async function businessInvitationsReleased(flags: FlagshipBinding | undefined): Promise<boolean> {
  if (!flags || !(await businessClaimReleased(flags))) return false;
  const details = await flags.getBooleanDetails("business-invitation-email", false);
  return !details.errorCode && details.value === true;
}

/** The single reminder after a delivered invitation links to the same claim page, so it needs claims released too. */
export async function businessInvitationRemindersReleased(flags: FlagshipBinding | undefined): Promise<boolean> {
  if (!flags || !(await businessClaimReleased(flags))) return false;
  const details = await flags.getBooleanDetails("business-invitation-reminder-email", false);
  return !details.errorCode && details.value === true;
}
