export const EDITORIAL_ACTIVITY_RETENTION_DAYS = 365;

export type EditorialActivityOperation
  = "media.correctionApplied" | "media.uploadPrepared" | "media.uploadFinalized";

export interface EditorialActivity {
  editorId: string;
  administratorId?: string;
  channel: "newsroom" | "administration" | "mcp";
  operation: EditorialActivityOperation;
  targetId: string;
  result: "completed";
  correlationId: string;
  createdAt: number;
  expiresAt: number;
  editorialClientId?: string;
  editorialDelegationId?: string;
  reason?: string;
}

const DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000;

export function editorialActivityExpiresAt(createdAt: number): number {
  return createdAt + EDITORIAL_ACTIVITY_RETENTION_DAYS * DAY_IN_MILLISECONDS;
}
