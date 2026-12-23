import { flagReleased, type FlagshipBinding } from "./flagRelease";

/** Gates new reports only; administrators can always read and close the ones already received. */
export const contentReportsReleased = (flags: FlagshipBinding | undefined) => flagReleased(flags, "content-reports");
