import { flagReleasedOrClosed } from "./flagRelease";

/** Gates new reports only; administrators can always read and close the ones already received. A Flagship failure closes them. */
export const contentReportsReleased = (env: Parameters<typeof flagReleasedOrClosed>[0], correlationId: string | null) => flagReleasedOrClosed(env, "content-reports", correlationId);
