"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { businessNameMaxLength } from "@tudomacae/advertiser-identity/discovery";
import { Button } from "@tudomacae/react-primitives/button";
import { Input } from "@tudomacae/react-primitives/input";
import { Textarea } from "@tudomacae/react-primitives/textarea";
import { PhotoField } from "@/features/business-claim/PageDraftForm";
import { FormingPage } from "./FormingPage";
import { isNamed, type useNewPageDraft } from "./newPageDraft";
import { phoneAnswer } from "./phoneAnswer";
import { PhoneField } from "./PhoneField";
import { farthestQuestion, openStep, questionSteps, settleStep, stepAfter, type QuestionStep } from "./previewStep";

/** The element that takes the focus when a step opens. */
export const stepFocusId = "passo";

type PageDraftStore = ReturnType<typeof useNewPageDraft>;
type QuestionProps = { store: PageDraftStore; advance: () => void };

function Question({ draftId, step, title, proceed, skip, waiting, children }: { draftId: string | undefined; step: QuestionStep; title: ReactNode; proceed: () => void; skip?: (() => void) | undefined; waiting?: boolean; children: ReactNode }) {
  const position = questionSteps.indexOf(step);
  return (
    <form
      noValidate
      className="space-y-2"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        proceed();
      }}
    >
      <div className="
        flex min-h-8 flex-wrap items-center justify-between gap-x-3 text-sm
        text-muted-foreground
      "
      >
        <p>{`Pergunta ${position + 1} de ${questionSteps.length}`}</p>
        {position > 0 && (
          <Button
            wrap
            type="button"
            variant="ghost"
            className="min-h-8"
            onClick={() => openStep(questionSteps[position - 1]!, draftId)}
          >
            Voltar
          </Button>
        )}
      </div>
      {title}
      {children}
      <div className="flex flex-wrap gap-3">
        <Button
          wrap
          type="submit"
          size="lg"
          disabled={waiting}
          className="min-h-12 flex-[1_1_9rem]"
        >
          Continuar
        </Button>
        {skip && (
          <Button
            wrap
            type="button"
            size="lg"
            variant="outline"
            disabled={waiting}
            className="min-h-12 flex-[1_1_6rem]"
            onClick={skip}
          >
            Pular
          </Button>
        )}
      </div>
    </form>
  );
}

const titleClass = "text-xl font-semibold tracking-tight";

function LabelTitle({ children }: { children: ReactNode }) {
  return <h1 className={titleClass}><label htmlFor={stepFocusId}>{children}</label></h1>;
}

function Hint({ children }: { children: ReactNode }) {
  return <p id="passo-dica" className="text-sm text-muted-foreground">{children}</p>;
}

function NameQuestion({ store: { draft, change }, advance }: QuestionProps) {
  const [refused, setRefused] = useState(false);
  const named = isNamed(draft?.title);
  const error = refused && !named;
  return (
    <Question
      draftId={draft?.id}
      step="nome"
      title={<LabelTitle>Qual é o nome do seu negócio, ou o seu?</LabelTitle>}
      proceed={() => named ? advance() : setRefused(true)}
    >
      <Hint>Sem conta e sem publicar. Vale para quem trabalha em casa.</Hint>
      <Input
        id={stepFocusId}
        maxLength={businessNameMaxLength}
        autoComplete="organization"
        placeholder="Ex.: Bolos da Ana"
        className="min-h-12 text-lg"
        value={draft?.title ?? ""}
        aria-invalid={error || undefined}
        aria-describedby={error ? "passo-erro passo-dica" : "passo-dica"}
        onChange={(event) => {
          settleStep("nome", draft?.id);
          change({ title: event.target.value });
        }}
      />
      {error && (
        <p
          id="passo-erro"
          role="alert"
          className="text-sm text-destructive"
        >
          Escreva um nome com pelo menos 3 letras.
        </p>
      )}
    </Question>
  );
}

function PhoneQuestion({ store: { draft, answer, change }, advance }: QuestionProps) {
  const [refused, setRefused] = useState(false);
  return (
    <Question
      draftId={draft?.id}
      step="whatsapp"
      title={<LabelTitle>Qual é o seu WhatsApp?</LabelTitle>}
      proceed={() => !answer.phone || phoneAnswer(answer.phone).outcome === "valid" ? advance() : setRefused(true)}
      skip={() => {
        change({ contacts: [] });
        advance();
      }}
    >
      <Hint>Só tem telefone fixo? Toque em Pular: você põe o número na hora de publicar.</Hint>
      <PhoneField
        id={stepFocusId}
        number={answer.phone}
        refused={refused}
        describedBy="passo-dica"
        change={number => change({ contacts: number ? [{ number, isWhatsapp: true }] : [] })}
      />
    </Question>
  );
}

function OfferQuestion({ store: { draft, change }, advance }: QuestionProps) {
  return (
    <Question
      draftId={draft?.id}
      step="o-que-faz"
      title={<LabelTitle>O que você vende ou faz?</LabelTitle>}
      proceed={advance}
      skip={() => {
        change({ description: "" });
        advance();
      }}
    >
      <Hint>Seu endereço só aparece se você escrever.</Hint>
      <Textarea
        id={stepFocusId}
        rows={3}
        maxLength={1000}
        placeholder="Ex.: Bolos caseiros por encomenda, com entrega no Centro"
        // A field that grew with the text would push "Continuar" behind the phone's keyboard.
        className="field-sizing-fixed resize-none text-lg"
        value={draft?.description ?? ""}
        aria-describedby="passo-dica"
        onChange={event => change({ description: event.target.value })}
      />
    </Question>
  );
}

function photoStatus({ preparingPhoto, answer }: PageDraftStore) {
  if (preparingPhoto) return "Preparando a foto…";
  return answer.photo ? "Foto pronta." : "";
}

function PhotoQuestion({ store, advance }: QuestionProps) {
  return (
    <Question
      draftId={store.draft?.id}
      step="foto"
      title={<h1 id={stepFocusId} tabIndex={-1} className={titleClass}>Quer pôr uma foto?</h1>}
      proceed={advance}
      skip={store.answer.photo ? undefined : advance}
      waiting={store.preparingPhoto}
    >
      <Hint>Pode ser do seu trabalho, do lugar ou o seu logotipo.</Hint>
      <PhotoField pageDraft={store} />
      <p role="status" className="text-sm">{photoStatus(store)}</p>
    </Question>
  );
}

const questions = { "nome": NameQuestion, "whatsapp": PhoneQuestion, "o-que-faz": OfferQuestion, "foto": PhotoQuestion };

export function PreviewQuestions({ step, store, started }: { step: QuestionStep; store: PageDraftStore; started: () => void }) {
  const Current = questions[step];
  return (
    <div className="space-y-2">
      <FormingPage answers={store.answer} step={step} />
      <Current
        store={store}
        advance={() => {
          if (step === "nome") started();
          const next = stepAfter(step, store.draft?.ready ?? false);
          store.change(next === "pagina" ? { ready: true } : { reached: farthestQuestion(next, store.draft?.reached ?? "nome") });
          openStep(next, store.draft?.id);
        }}
      />
      {!store.stored && <p role="status" className="text-sm">Este navegador não deixou guardar. Se você sair desta página, o que escreveu se perde.</p>}
    </div>
  );
}
