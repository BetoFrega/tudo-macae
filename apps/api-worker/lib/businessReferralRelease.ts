interface FlagshipBinding {
  getBooleanDetails(flagKey: string, defaultValue: boolean): Promise<{ value: boolean; errorCode?: string }>;
}

/** Same Flagship flag the web Worker reads; a missing binding or an evaluation error keeps the referral program's features closed. */
export async function businessReferralProgramReleased(flags: FlagshipBinding | undefined): Promise<boolean> {
  if (!flags) return false;
  const details = await flags.getBooleanDetails("business-referral-program", false);
  return !details.errorCode && details.value === true;
}
