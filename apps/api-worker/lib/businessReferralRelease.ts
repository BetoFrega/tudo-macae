import { flagReleased, flagReleasedOrClosed, type FlagshipBinding } from "./flagRelease";

export const businessReferralProgramReleased = (flags: FlagshipBinding | undefined) => flagReleased(flags, "business-referral-program");
/** A Flagship failure closes the store and is logged, so referral credits that stop meanwhile leave a signal. */
export const businessPointsStoreReleased = (env: Parameters<typeof flagReleasedOrClosed>[0], correlationId: string | null) => flagReleasedOrClosed(env, "business-points-store", correlationId);
