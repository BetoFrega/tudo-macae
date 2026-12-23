import { flagReleased, type FlagshipBinding } from "./flagRelease";

/**
 * Gates new hides, notices of deletion and the record of role changes; a review and a restore never depend on it.
 * Deleting an ad or a profile and changing a role read it too, so a Flagship failure must close the release, never stop them.
 */
export const contentModerationReleased = (flags: FlagshipBinding | undefined) => flagReleased(flags, "content-moderation").catch(() => false);
