"use client";

import { useRouter } from "next/navigation";
import posthog from "@/integrations/analytics/posthog";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { businessPagePreviewEvent } from "@tudomacae/advertiser-identity/businessAnalytics";
import { businessPagePreviewPublicationPath, type BusinessCreationSurface } from "@tudomacae/advertiser-identity/discovery";
import { Button } from "@tudomacae/react-primitives/button";
import { useAuth } from "@/features/authentication/AuthContext";
import { useLoginModal } from "@/features/authentication/LoginModalContext";
import { DiscardDraft } from "@/features/business-claim/PageDraftForm";
import { BeforePublishing } from "./BeforePublishing";
import { EditPublishedPage, PublishedHeading } from "./CreatedPage";
import { describePage } from "./FormingPage";
import { isNamed, useNewPageDraft, useWaitingPage, type NewPageDraft } from "./newPageDraft";
import { photoSentElsewhere, usePhotoDelivery } from "./photoDelivery";
import { useLostFocus } from "./useLostFocus";
import { PreviewQuestions, stepFocusId } from "./PreviewQuestions";
import { openStep, usePreviewStep, type PreviewStep } from "./previewStep";
import { ReadyPage } from "./ReadyPage";
import { WhichPage } from "./WhichPage";

type PreviewStore = ReturnType<typeof useNewPageDraft>;
type ReportedStep = "started" | "ready_viewed" | "publish_followed";

const journeyMarker = "data-registration-journey";

/**
 * Where the step starts: its top or, when the page forming above it is too tall for the question to fit, the question.
 * The router scrolls to the element that the address names, or to the top of the document when there is none, and may do it
 * after this page scrolled. So the start of the step carries the name in the address.
 */
function markStepStart(container: HTMLElement, step: PreviewStep) {
  const question = container.querySelector("form");
  const height = (window.visualViewport?.height ?? window.innerHeight) - parseFloat(getComputedStyle(container).scrollMarginTop || "0");
  const fits = !question || question.getBoundingClientRect().bottom - container.getBoundingClientRect().top <= height;
  const start = fits ? container : question;
  container.removeAttribute("id");
  question?.removeAttribute("id");
  start.id = window.location.hash.slice(1) || step;
  return start;
}

/** Four questions that form the page in this browser. Nothing leaves it before the person decides to publish. */
export function BusinessPagePreview({ origin, surface }: { origin: string; surface: BusinessCreationSurface }) {
  const router = useRouter();
  const { afterSessionRead } = useAuth();
  const { openLoginModal } = useLoginModal();
  const store = useNewPageDraft();
  const step = usePreviewStep(isNamed(store.answer.title), store.draft);
  const publication = usePublicationToShow(store.draft);
  const choice = useWaitingPage(store);
  const undecided = choice.otherTitle;
  const container = useRef<HTMLDivElement>(null);
  const lostFocus = useLostFocus(container);
  const shownStep = useRef(step);
  const [announcement, setAnnouncement] = useState("");
  const reported = useRef(new Set<string>());

  function reportOnce(reportedStep: ReportedStep) {
    if (reported.current.has(reportedStep)) return;
    reported.current.add(reportedStep);
    const event = businessPagePreviewEvent({ source: surface, step: reportedStep });
    posthog.capture(event.name, event.properties);
  }

  useEffect(() => {
    if (step === "pagina" && !publication && !undecided) reportOnce("ready_viewed");
  });

  useEffect(() => {
    if (!container.current) return;
    const start = markStepStart(container.current, step);
    if (shownStep.current === step) return;
    shownStep.current = step;
    // From the top of the step, "Continuar" stays above a phone's keyboard; focusing alone would scroll only as far as the field.
    start.scrollIntoView({ block: "start" });
    document.getElementById(stepFocusId)?.focus({ preventScroll: true });
    setAnnouncement(describePage(store.answer));
  }, [step, store.answer]);

  useEffect(() => {
    // A keyboard that opens over the page hides "Continuar" while the browser scrolls only as far as the field.
    function keepStepAboveKeyboard() {
      // Zooming also resizes the visual viewport, and then the person chooses what to look at.
      if (window.visualViewport?.scale !== 1) return;
      if (container.current?.contains(document.activeElement) && document.activeElement?.matches("input, textarea")) markStepStart(container.current, shownStep.current).scrollIntoView({ block: "start" });
    }
    window.visualViewport?.addEventListener("resize", keepStepAboveKeyboard);
    return () => window.visualViewport?.removeEventListener("resize", keepStepAboveKeyboard);
  }, []);

  useLayoutEffect(() => {
    // The router keeps the page it leaves mounted and hidden; the marker must not change the header of the next one.
    // The element that carries it must stay the same in every state: a new one, made while hidden, would bring the marker back.
    const element = container.current;
    element?.setAttribute(journeyMarker, "");
    return () => element?.removeAttribute(journeyMarker);
  }, []);

  /** The account form may take long enough for another tab to change the draft, so the address says which one the person chose to publish. */
  function goPublish() {
    const publicationPath = businessPagePreviewPublicationPath(surface, store.draft?.id ?? "");
    afterSessionRead((signedIn) => {
      const publish = () => router.push(publicationPath);
      if (signedIn) publish();
      else openLoginModal(publish, undefined, "create-business");
    });
  }

  return (
    // `ph-no-capture` keeps what the person writes out of autocapture. `data-registration-journey` drops the header's
    // registration button and lets the header scroll away. With at least a screen of height, any step can scroll to the top and stay above a keyboard.
    <div
      ref={container}
      {...lostFocus}
      data-registration-journey
      className="
        ph-no-capture min-h-svh scroll-mt-2
        [&_form]:scroll-mt-2
      "
      // The announcement describes the page at the start of the step; an answer makes it out of date.
      onChange={() => setAnnouncement("")}
    >
      <p role="status" className="sr-only">{announcement}</p>
      {undecided && <WhichPage draftId={store.draft?.id ?? ""} title={store.answer.title} otherTitle={undecided} published={!!publication} choice={choice} />}
      {!undecided && publication && <PublishedPage {...publication} store={store} proceed={goPublish} />}
      {!undecided && !publication && (
        <DraftStep
          step={step}
          store={store}
          origin={origin}
          report={reportOnce}
          proceed={goPublish}
        />
      )}
    </div>
  );
}

interface DraftStepProps { step: PreviewStep; store: PreviewStore; origin: string; report: (step: ReportedStep) => void; proceed: () => void }

function DraftStep({ step, store, origin, report, proceed }: DraftStepProps) {
  if (step === "publicar") return <BeforePublishing draftId={store.draft?.id} preparingPhoto={store.preparingPhoto} proceed={proceed} />;
  if (step !== "pagina") return <PreviewQuestions key={step} step={step} store={store} started={() => report("started")} />;
  // A confirmation to erase left open must not outlive its draft.
  return (
    <ReadyPage
      key={store.draft?.id}
      store={store}
      origin={origin}
      publish={() => {
        report("publish_followed");
        openStep("publicar", store.draft?.id);
      }}
    />
  );
}

/** The page this draft became. It outlasts the draft, which another tab erases when the photo arrives, until this one erases it or is left. */
function usePublicationToShow(draft: NewPageDraft | null) {
  const profileId = draft?.published?.profileId;
  const [shown, remember] = useState<string>();
  const shownId = profileId ?? (draft ? undefined : shown);
  return shownId ? { profileId: shownId, remember } : undefined;
}

function PublishedPage({ profileId, remember, store, proceed }: { profileId: string; remember: (profileId?: string) => void; store: PreviewStore; proceed: () => void }) {
  useEffect(() => {
    remember(profileId);
    // The router hides the page it leaves, and whoever comes back may be starting another one.
    return () => remember(undefined);
  }, [profileId, remember]);
  function discard() {
    remember(undefined);
    store.discard();
  }
  return (
    <div className="space-y-4">
      <PublishedHeading />
      {store.draft
        ? <PhotoLeftToSend key={store.draft.id} draftId={store.draft.id ?? ""} proceed={proceed} discard={discard} />
        : <EditPublishedPage id={profileId} />}
    </div>
  );
}

/** The page exists and this browser still keeps the photo that did not reach it. */
function PhotoLeftToSend({ draftId, proceed, discard }: { draftId: string; proceed: () => void; discard: () => void }) {
  const { state, act } = usePhotoDelivery(draftId);
  if (state === "elsewhere") return <p role="status">{photoSentElsewhere}</p>;
  if (state === "checking") return null;
  return (
    <>
      <p>Falta enviar a sua foto, que continua guardada neste aparelho.</p>
      <div className="flex flex-wrap gap-3">
        <Button type="button" wrap className="min-h-11" onClick={proceed}>Continuar</Button>
        <DiscardDraft description="A foto sai deste aparelho. A página publicada não muda." discard={() => void act(discard)} />
      </div>
    </>
  );
}
