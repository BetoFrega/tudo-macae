import type { createAdministrativeHistory } from "@tudomacae/advertiser-identity/administrativeHistory";
import type { ModerationDecisionInput, ModerationHideInput, ModerationResult, ModerationReviewInput, ModerationTargetInput } from "@tudomacae/advertiser-identity/moderation";
import { route } from "./route";

type Decide = (input: ModerationDecisionInput) => Promise<ModerationResult>;

/** The Worker resolves the actor and its role from the session; callers never name them. */
export const moderation = {
  hide: route<(input: ModerationHideInput) => Promise<ModerationResult>>("moderation.hide", input => input, true),
  restore: route<Decide>("moderation.restore", input => input, true),
  keep: route<Decide>("moderation.keep", input => input, true),
  clearPhotos: route<(input: ModerationTargetInput) => Promise<{ cleared: boolean }>>("moderation.clearPhotos", input => input, true),
  requestReview: route<(input: ModerationReviewInput) => Promise<ModerationResult>>("moderation.requestReview", input => input, true),
  history: route<(input: { cursor?: string }) => ReturnType<ReturnType<typeof createAdministrativeHistory>["read"]>>("moderation.history", input => input),
};
