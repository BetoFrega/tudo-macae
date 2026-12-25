"use client";

import { unstable_rethrow } from "next/navigation";
import { startTransition, useEffect, useId, useRef, useState } from "react";
import { reportTextLimit } from "@tudomacae/advertiser-identity/contentReport";
import { reportCategories } from "@tudomacae/advertiser-identity/reportCategories";
import type { ModerationTargetKind } from "@tudomacae/advertiser-identity/moderation";
import { Button } from "@tudomacae/react-primitives/button";
import { Input } from "@tudomacae/react-primitives/input";
import { Label } from "@tudomacae/react-primitives/label";
import { Textarea } from "@tudomacae/react-primitives/textarea";
import { submitAnonymousReport, submitIdentifiedReport } from "./actions";
import { CategoryGuidance, CategoryOptions, ModeOptions, ReportAccountStep, type ReportAccount } from "./ContentReportFields";
import { keepReportDraft, takeReportDraft, type ReportAnswers } from "./reportDraft";

type Field = "category" | "mode" | "name" | "text";
const messages: Record<Field, string> = { category: "Escolha o que aconteceu.", mode: "Escolha como enviar.", name: "Informe seu nome.", text: "Conte o que aconteceu." };

function FieldError({ id, message }: { id: string; message: string | undefined }) {
  return message ? <p id={id} role="alert" className="text-sm text-destructive">{message}</p> : null;
}

type TextInputProps = { id: string; value: string; error: string | undefined; onChange: (value: string) => void };

function NameField({ id, value, error, onChange }: TextInputProps) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>Seu nome</Label>
      <Input
        id={id}
        name="name"
        autoComplete="name"
        maxLength={120}
        className="min-h-11"
        value={value}
        aria-invalid={Boolean(error)}
        aria-describedby={error && `${id}-error`}
        onChange={event => onChange(event.target.value)}
      />
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

function TextField({ id, value, error, onChange, ownership }: TextInputProps & { ownership: boolean }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{ownership ? "Qual é a sua ligação com o negócio?" : "O que está errado?"}</Label>
      <Textarea id={id} name="text" rows={5} maxLength={reportTextLimit} value={value} aria-invalid={Boolean(error)} aria-describedby={`${id}-hint${error ? ` ${id}-error` : ""}`} onChange={event => onChange(event.target.value)} />
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">
        {ownership ? "Conte como podemos confirmar que o negócio é seu. Não inclua documentos nem dados pessoais que não sejam necessários." : "Diga qual parte do conteúdo tem o problema. O que você escrever pode identificar você, então não inclua dados pessoais que não sejam necessários."}
      </p>
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

function missingField({ category, mode, name, text }: ReportAnswers): Field | undefined {
  if (!category) return "category";
  if (!mode) return "mode";
  if (mode === "identified" && !name.trim()) return "name";
  return text.trim() ? undefined : "text";
}

export function ContentReportForm({ kind, id, account }: { kind: ModerationTargetKind; id: string; account: ReportAccount | null }) {
  const fieldId = useId();
  const [given, setAnswers] = useState<ReportAnswers>({ category: undefined, mode: undefined, name: "", text: "" });
  const ownership = given.category !== undefined && reportCategories[given.category].ownership === true;
  // The choice made for another reason waits, in case the person goes back to it.
  const answers: ReportAnswers = ownership ? { ...given, mode: "identified" } : given;
  const { category, mode, name, text } = answers;
  const [invalid, setInvalid] = useState<Field>();
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const attempt = useRef<{ id: string; report: string }>(undefined);
  const form = useRef<HTMLFormElement>(null);
  const blocked = mode === "identified" && account?.emailVerified !== true;

  // The server cannot see the draft, so it returns after the first render.
  useEffect(() => {
    const draft = takeReportDraft(kind, id);
    if (draft) startTransition(() => setAnswers(draft));
  }, [kind, id]);

  /** A corrected answer takes its message away. */
  const answer = <Name extends Field>(field: Name) => (value: ReportAnswers[Name]) => {
    setAnswers(current => ({ ...current, [field]: value }));
    setInvalid(current => (current === field ? undefined : current));
  };

  /** The same answers repeat their submission, which the server stores once; corrected answers are another report. */
  function submissionIdOf(report: object) {
    const sent = JSON.stringify(report);
    if (attempt.current?.report !== sent) attempt.current = { id: crypto.randomUUID(), report: sent };
    return attempt.current.id;
  }

  async function send() {
    const missing = missingField(answers);
    setInvalid(missing);
    setError("");
    if (missing) {
      form.current?.querySelector<HTMLElement>(`[name="${missing}"]`)?.focus();
      return;
    }
    setSending(true);
    const report = { submissionId: submissionIdOf(answers), kind, id, category, text };
    // The router keeps this page, so whoever comes back after sending finds the button ready again.
    const result = await (mode === "identified" ? submitIdentifiedReport({ ...report, name }) : submitAnonymousReport(report))
      .catch((failure: unknown) => {
        unstable_rethrow(failure);
        return { success: false as const, error: "Não foi possível enviar. Tente novamente." };
      })
      .finally(() => setSending(false));
    // A report that was accepted leaves for the confirmation page and returns nothing.
    if (!result || result.success) return;
    setError(result.error);
  }

  const errorOf = (field: Field) => (invalid === field ? messages[field] : undefined);
  const described = (field: Field) => (invalid === field ? `${fieldId}-${field}-error` : undefined);

  return (
    <form
      ref={form}
      noValidate
      className="ph-no-capture mt-8 space-y-8"
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <CategoryOptions kind={kind} value={category} onChange={answer("category")} describedBy={described("category")} />
      <FieldError id={`${fieldId}-category-error`} message={errorOf("category")} />
      <CategoryGuidance category={category} />
      {!ownership && <ModeOptions value={mode} onChange={answer("mode")} describedBy={described("mode")} />}
      <FieldError id={`${fieldId}-mode-error`} message={errorOf("mode")} />
      {blocked
        ? <ReportAccountStep account={account} kind={kind} id={id} onLeave={() => keepReportDraft({ kind, id, ...answers })} />
        : (
            <>
              {mode === "identified" && <NameField id={`${fieldId}-name`} value={name} error={errorOf("name")} onChange={answer("name")} />}
              <TextField ownership={ownership} id={`${fieldId}-text`} value={text} error={errorOf("text")} onChange={answer("text")} />
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
              <Button type="submit" wrap className="min-h-11" disabled={sending}>{sending ? "Enviando…" : "Enviar denúncia"}</Button>
            </>
          )}
    </form>
  );
}
