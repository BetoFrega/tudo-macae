export interface FlagshipBinding {
  getBooleanDetails(flagKey: string, defaultValue: boolean): Promise<{ value: boolean; errorCode?: string }>;
}

/** Same Flagship flags the web Worker reads; a missing binding or an evaluation error keeps the feature closed. */
export async function flagReleased(flags: FlagshipBinding | undefined, flagKey: string): Promise<boolean> {
  if (!flags) return false;
  const details = await flags.getBooleanDetails(flagKey, false);
  return !details.errorCode && details.value === true;
}
