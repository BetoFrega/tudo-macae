import type { ModerationTargetKind } from "./moderation";

/** Where the history shows the newest decision on reports of one content; the daily digest links to it. */
export const reportDecisionAnchor = (kind: ModerationTargetKind, id: string) => `denuncia-${kind}-${encodeURIComponent(id)}`;
