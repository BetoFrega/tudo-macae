"use client";

import { useSyncExternalStore } from "react";

export const questionSteps = ["nome", "whatsapp", "o-que-faz", "foto"] as const;
export type QuestionStep = typeof questionSteps[number];
export type PreviewStep = QuestionStep | "pagina" | "publicar";

/** How far the person got with a draft. */
export interface DraftProgress {
  /** The last question the person got to. */
  reached?: QuestionStep;
  /** The person already saw the page ready, so each later change leads back to it. */
  ready?: boolean;
}

const steps: readonly string[] = [...questionSteps, "pagina", "publicar"];

function subscribe(listener: () => void) {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
}

/** The step lives in the address, so the browser's Back returns to the question before. The address may be left from an earlier draft, that another tab replaced, so it only leads to a step this draft reached. */
export function usePreviewStep(named: boolean, progress: DraftProgress | null): PreviewStep {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash.slice(1), () => "");
  if (!named) return "nome";
  const { ready = false, reached = "nome" } = progress ?? {};
  if (steps.includes(hash) && (ready || steps.indexOf(hash) <= steps.indexOf(reached))) return hash as PreviewStep;
  return ready ? "pagina" : "nome";
}

export function openStep(step: PreviewStep) {
  window.location.hash = step;
}

/** Gives the address the step on screen. Without it, a name that becomes long enough would jump to the step the address still holds. */
export function settleStep(step: PreviewStep) {
  // Replacing the location instead would make the router scroll to the top while the person types.
  if (window.location.hash !== `#${step}`) window.history.replaceState(window.history.state, "", `#${step}`);
}

/** Going back does not take away the questions already reached. */
export function farthestQuestion(one: QuestionStep, other: QuestionStep) {
  return steps.indexOf(one) > steps.indexOf(other) ? one : other;
}

/** An edited answer returns to the page; a first answer leads to the next question. */
export function stepAfter(step: QuestionStep, ready: boolean): QuestionStep | "pagina" {
  return ready ? "pagina" : questionSteps[questionSteps.indexOf(step) + 1] ?? "pagina";
}
