import { flagReleased, type FlagshipBinding } from "./flagRelease";

export const businessReferralProgramReleased = (flags: FlagshipBinding | undefined) => flagReleased(flags, "business-referral-program");
export const businessPointsStoreReleased = (flags: FlagshipBinding | undefined) => flagReleased(flags, "business-points-store");
