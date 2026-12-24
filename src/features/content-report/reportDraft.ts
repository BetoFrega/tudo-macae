import { z } from "zod";
import { reportCategories, type ReportCategory } from "@tudomacae/advertiser-identity/contentReport";
import type { ModerationTargetKind } from "@tudomacae/advertiser-identity/moderation";
import type { ReportMode } from "./ContentReportFields";

export interface ReportAnswers { category: ReportCategory | undefined; mode: ReportMode | undefined; name: string; text: string }

const storageKey = "content-report-draft";
const draftSchema = z.object({
  kind: z.enum(["business", "ad"]), id: z.string(),
  category: z.enum(Object.keys(reportCategories) as [ReportCategory, ...ReportCategory[]]).optional(),
  mode: z.enum(["anonymous", "identified"]).optional(), name: z.string(), text: z.string(),
});
type ReportDraft = ReportAnswers & { kind: ModerationTargetKind; id: string };

/** Kept by this tab only, and only while the person leaves to confirm an address; blocked storage just loses the draft. */
export function keepReportDraft(draft: ReportDraft) {
  try {
    sessionStorage.setItem(storageKey, JSON.stringify(draft));
  }
  catch { /* The form still works without it. */ }
}

/** Returns the draft of this content once and forgets it, whichever content it was about. */
export function takeReportDraft(kind: ModerationTargetKind, id: string): ReportAnswers | undefined {
  try {
    const stored = sessionStorage.getItem(storageKey);
    sessionStorage.removeItem(storageKey);
    const draft = draftSchema.safeParse(JSON.parse(stored ?? "null")).data;
    return draft?.kind === kind && draft.id === id ? { category: draft.category, mode: draft.mode, name: draft.name, text: draft.text } : undefined;
  }
  catch {
    return undefined;
  }
}
