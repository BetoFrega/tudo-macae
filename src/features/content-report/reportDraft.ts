import { z } from "zod";
import { reportCategorySchema, type ReportCategory } from "@tudomacae/advertiser-identity/reportCategories";
import type { ModerationTargetKind } from "@tudomacae/advertiser-identity/moderation";
import type { ReportMode } from "./ContentReportFields";

export interface ReportAnswers { category: ReportCategory | undefined; mode: ReportMode | undefined; name: string; text: string; photos: string[] }

const storageKey = "content-report-draft";
const draftSchema = z.object({
  kind: z.enum(["business", "ad"]), id: z.string(),
  category: reportCategorySchema.optional(),
  mode: z.enum(["anonymous", "identified"]).optional(), name: z.string(), text: z.string(), photos: z.array(z.string()).default([]),
});
export type ReportField = "category" | "mode" | "name" | "photos" | "text";
export const missingMessages: Record<ReportField, string> = { category: "Escolha o que aconteceu.", mode: "Escolha como enviar.", name: "Informe seu nome.", photos: "Marque pelo menos uma foto.", text: "Conte o que aconteceu." };

/** The first answer still missing, in the order of the form. `uploaded` are the photos that the person can mark. */
export function missingField({ category, mode, name, photos, text }: ReportAnswers, uploaded: string[]): ReportField | undefined {
  if (!category) return "category";
  if (!mode) return "mode";
  if (mode === "identified" && !name.trim()) return "name";
  if (mode === "identified" && category === "intimate" && uploaded.length > 0 && photos.length === 0) return "photos";
  return text.trim() ? undefined : "text";
}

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
    return draft?.kind === kind && draft.id === id ? { category: draft.category, mode: draft.mode, name: draft.name, text: draft.text, photos: draft.photos } : undefined;
  }
  catch {
    return undefined;
  }
}
