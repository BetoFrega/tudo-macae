"use client";

import { useSyncExternalStore } from "react";

export const questionSteps = ["nome", "whatsapp", "o-que-faz", "foto"] as const;
export type QuestionStep = typeof questionSteps[number];
export type PreviewStep = QuestionStep | "pagina" | "publicar";

/** How far the person got with a draft. */
export interface DraftProgress {
  id?: string;
  /** The last question the person got to. */
  reached?: QuestionStep | undefined;
  /** The person already saw the page ready, so each later change leads back to it. */
  ready?: boolean | undefined;
}

const steps: readonly PreviewStep[] = [...questionSteps, "pagina", "publicar"];

function subscribe(listener: () => void) {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
}

/** Each address names the draft its step belongs to: a reload or the browser's Back may bring one from a draft that another took the place of. */
const stepAddress = (step: PreviewStep, draftId = "") => `#${step}:${draftId}`;

/** The step lives in the address, so the browser's Back returns to the question before. It opens only for the draft it names, and only if that draft reached it. */
export function usePreviewStep(named: boolean, progress: DraftProgress | null): PreviewStep {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash, () => "");
  if (!named) return "nome";
  const { id, ready = false, reached = "nome" } = progress ?? {};
  const step = steps.find(candidate => stepAddress(candidate, id) === hash);
  if (step && (ready || steps.indexOf(step) <= steps.indexOf(reached))) return step;
  return ready ? "pagina" : "nome";
}

/** `draftId` is the draft on screen. The browser may already keep another one, which this step must not open. */
export function openStep(step: PreviewStep, draftId: string | undefined) {
  window.location.hash = stepAddress(step, draftId);
}

/** Gives the address the step on screen. Without it, a name that becomes long enough would jump to the step the address still holds. */
export function settleStep(step: PreviewStep, draftId: string | undefined) {
  const address = stepAddress(step, draftId);
  // Replacing the location instead would make the router scroll to the top while the person types.
  if (window.location.hash !== address) window.history.replaceState(window.history.state, "", address);
}

/** Going back does not take away the questions already reached. */
export function farthestQuestion(one: QuestionStep, other: QuestionStep) {
  return steps.indexOf(one) > steps.indexOf(other) ? one : other;
}

/** An edited answer returns to the page; a first answer leads to the next question. */
export function stepAfter(step: QuestionStep, ready: boolean): QuestionStep | "pagina" {
  return ready ? "pagina" : questionSteps[questionSteps.indexOf(step) + 1] ?? "pagina";
}
