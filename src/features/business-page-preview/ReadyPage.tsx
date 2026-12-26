"use client";

import { useState } from "react";
import { Button } from "@tudomacae/react-primitives/button";
import { ImprovedPage, WhatsAppLink } from "@/features/business-claim/BusinessPageMockup";
import { DiscardDraft } from "@/features/business-claim/PageDraftForm";
import { PageVersionTabs } from "@/features/business-claim/PageVersionTabs";
import type { useNewPageDraft } from "./newPageDraft";
import { stepFocusId } from "./PreviewQuestions";
import { openStep, type QuestionStep } from "./previewStep";

const tabs = [
  { id: "page", label: "A página" },
  { id: "whatsapp", label: "No WhatsApp" },
] as const;

type PageDraftStore = ReturnType<typeof useNewPageDraft>;

function mockedBusiness({ draft, answer }: PageDraftStore) {
  return {
    // The address gets its real code when the page is published.
    id: "…",
    title: answer.title,
    description: answer.description,
    contacts: (draft?.contacts ?? []).filter(({ number }) => number !== ""),
    ...(answer.photo ? { photoURL: answer.photo } : {}),
  };
}

function shortcuts({ phone, description, photo }: PageDraftStore["answer"]): { step: QuestionStep; label: string }[] {
  return [
    { step: "nome", label: "Mudar o nome" },
    { step: "whatsapp", label: phone ? "Mudar o WhatsApp" : "Pôr o WhatsApp" },
    { step: "o-que-faz", label: description ? "Mudar o que você faz" : "Dizer o que você faz" },
    { step: "foto", label: photo ? "Mudar a foto" : "Pôr uma foto" },
  ];
}

export function ReadyPage({ store, origin, publish }: { store: PageDraftStore; origin: string; publish: () => void }) {
  const [tab, setTab] = useState<typeof tabs[number]["id"]>("page");
  const { draft, answer, stored, discard } = store;
  const business = mockedBusiness(store);
  return (
    <div className="space-y-5">
      <h1
        id={stepFocusId}
        tabIndex={-1}
        className="text-3xl font-semibold tracking-tight"
      >
        Esta é a sua página
      </h1>
      <p>
        {stored
          ? "Ela ainda não está publicada: só você vê, neste aparelho. O que você escreveu fica guardado aqui por 30 dias."
          : "Ela ainda não está publicada: só você vê, neste aparelho. Este navegador não deixou guardar: se você sair desta página, o que escreveu se perde."}
      </p>
      <PageVersionTabs tabs={tabs} selected={tab} select={setTab} />
      <div
        role="tabpanel"
        id="page-version"
        aria-labelledby={`tab-${tab}`}
        tabIndex={0}
        className="
          focus-visible:outline-2 focus-visible:outline-offset-4
          focus-visible:outline-primary
        "
      >
        <h2 className="sr-only">{tabs.find(({ id }) => id === tab)?.label}</h2>
        {tab === "page" && <ImprovedPage business={business} activities={[]} />}
        {tab === "whatsapp" && (
          <>
            <WhatsAppLink business={business} origin={origin} />
            {!answer.photo && (
              <Button
                type="button"
                wrap
                variant="outline"
                className="mt-3 min-h-11"
                onClick={() => openStep("foto", draft?.id)}
              >
                Pôr minha foto
              </Button>
            )}
          </>
        )}
      </div>
      <Button
        wrap
        type="button"
        size="lg"
        className="min-h-12 w-full"
        onClick={publish}
      >
        Gostei, quero publicar grátis
      </Button>
      <section aria-labelledby="mudar-respostas" className="space-y-3">
        <h2 id="mudar-respostas" className="text-lg font-semibold">Quer mudar algo?</h2>
        <div className="flex flex-wrap gap-2">
          {shortcuts(answer).map(({ step, label }) => (
            <Button
              key={step}
              type="button"
              variant="outline"
              wrap
              className="min-h-11"
              onClick={() => openStep(step, draft?.id)}
            >
              {label}
            </Button>
          ))}
          <DiscardDraft description="O nome, o WhatsApp, o texto e a foto saem deste aparelho. Nada disso foi publicado." discard={discard} />
        </div>
      </section>
    </div>
  );
}
