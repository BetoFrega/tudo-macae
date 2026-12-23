import { flagReleased, type FlagshipBinding } from "./flagRelease";

/** Gates new hides, notices of deletion and the record of role changes; a review and a restore never depend on it. */
export const contentModerationReleased = (flags: FlagshipBinding | undefined) => flagReleased(flags, "content-moderation");
