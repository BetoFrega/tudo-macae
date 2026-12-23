import { flagReleased, type FlagshipBinding } from "./flagRelease";

/** Gates new reports only; administrators can always read and close the ones already received. A Flagship failure closes them. */
export const contentReportsReleased = (flags: FlagshipBinding | undefined) => flagReleased(flags, "content-reports").catch(() => false);
