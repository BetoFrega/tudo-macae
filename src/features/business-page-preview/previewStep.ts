"use client";

import { useSyncExternalStore } from "react";

export const questionSteps = ["nome", "whatsapp", "o-que-faz", "foto"] as const;
export type QuestionStep = typeof questionSteps[number];
export type PreviewStep = QuestionStep | "pagina" | "publicar";

const steps: readonly string[] = [...questionSteps, "pagina", "publicar"];

function subscribe(listener: () => void) {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
}

/** The step lives in the address, so the browser's Back returns to the question before. Without a name there is only the first question, whatever the address says. */
export function usePreviewStep({ named, ready }: { named: boolean; ready: boolean }): PreviewStep {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash.slice(1), () => "");
  if (!named) return "nome";
  if (steps.includes(hash)) return hash as PreviewStep;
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

/** An edited answer returns to the page; a first answer leads to the next question. */
export function stepAfter(step: QuestionStep, ready: boolean): PreviewStep {
  return ready ? "pagina" : questionSteps[questionSteps.indexOf(step) + 1] ?? "pagina";
}
