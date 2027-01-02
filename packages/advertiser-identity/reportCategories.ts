import { z } from "zod";

export type ReportCategory = "fraud" | "prohibited" | "incorrect" | "spam" | "ownership" | "other" | "intimate" | "violence_against_women" | "child_safety";
interface ReportCategoryRule {
  label: string;
  /** Administrators hear at once, besides finding it in the daily digest. */
  urgent: boolean;
  /** The legal deadline to decide, counted from the report. */
  decideWithinMs?: number;
  /** Law 15.211/2025, article 27, has the content itself kept for the authorities. */
  preserves?: true;
  /** A claim that the Negócio belongs to the person: only for a Negócio, and only with an account to answer. It transfers nothing. */
  ownership?: true;
}
const hour = 60 * 60 * 1000;
/** Deadlines: Decree 12.976/2026, article 7 (intimate images) and article 12 (violence against women). */
export const reportCategories: Record<ReportCategory, ReportCategoryRule> = {
  fraud: { label: "Suspeita de golpe", urgent: true },
  prohibited: { label: "Produto proibido ou conteúdo impróprio", urgent: false },
  incorrect: { label: "Informação errada ou desatualizada", urgent: false },
  spam: { label: "Propaganda repetida", urgent: false },
  ownership: { label: "Esse negócio é meu", urgent: false, ownership: true },
  other: { label: "Outro problema", urgent: false },
  intimate: { label: "Imagem íntima publicada sem autorização", urgent: true, decideWithinMs: 2 * hour },
  violence_against_women: { label: "Violência contra a mulher", urgent: true, decideWithinMs: 24 * hour },
  child_safety: { label: "Exploração ou abuso de criança ou adolescente", urgent: true, preserves: true },
};
export const reportCategorySchema = z.enum(Object.keys(reportCategories) as [ReportCategory, ...ReportCategory[]], "Escolha o que aconteceu.");
