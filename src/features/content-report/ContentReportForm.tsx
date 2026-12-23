"use client";

import { unstable_rethrow } from "next/navigation";
import { useId, useRef, useState } from "react";
import { reportTextLimit, type ReportCategory } from "@tudomacae/advertiser-identity/contentReport";
import type { ModerationTargetKind } from "@tudomacae/advertiser-identity/moderation";
import { Button } from "@tudomacae/react-primitives/button";
import { Input } from "@tudomacae/react-primitives/input";
import { Label } from "@tudomacae/react-primitives/label";
import { Textarea } from "@tudomacae/react-primitives/textarea";
import { submitAnonymousReport, submitIdentifiedReport } from "./actions";
import { CategoryGuidance, CategoryOptions, ModeOptions, ReportAccountStep, type ReportAccount, type ReportMode } from "./ContentReportFields";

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

function TextField({ id, value, error, onChange }: TextInputProps) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>O que está errado?</Label>
      <Textarea id={id} name="text" rows={5} maxLength={reportTextLimit} value={value} aria-invalid={Boolean(error)} aria-describedby={`${id}-hint${error ? ` ${id}-error` : ""}`} onChange={event => onChange(event.target.value)} />
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">
        Diga qual parte do conteúdo tem o problema. O que você escrever pode identificar você, então não inclua dados pessoais que não sejam necessários.
      </p>
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

function missingField({ category, mode, name, text }: { category: ReportCategory | undefined; mode: ReportMode | undefined; name: string; text: string }): Field | undefined {
  if (!category) return "category";
  if (!mode) return "mode";
  if (mode === "identified" && !name.trim()) return "name";
  return text.trim() ? undefined : "text";
}

export function ContentReportForm({ kind, id, account }: { kind: ModerationTargetKind; id: string; account: ReportAccount | null }) {
  const fieldId = useId();
  const [category, setCategory] = useState<ReportCategory>();
  const [mode, setMode] = useState<ReportMode>();
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [invalid, setInvalid] = useState<Field>();
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const blocked = mode === "identified" && account?.emailVerified !== true;

  async function send() {
    const missing = missingField({ category, mode, name, text });
    setInvalid(missing);
    setError("");
    if (missing) {
      form.current?.querySelector<HTMLElement>(`[name="${missing}"]`)?.focus();
      return;
    }
    setSending(true);
    const report = { kind, id, category, text };
    const result = await (mode === "identified" ? submitIdentifiedReport({ ...report, name }) : submitAnonymousReport(report))
      .catch((failure: unknown) => {
        unstable_rethrow(failure);
        return { success: false as const, error: "Não foi possível enviar. Tente novamente." };
      });
    // A report that was accepted leaves for the confirmation page and returns nothing.
    if (!result || result.success) return;
    setSending(false);
    setError(result.error);
  }

  const errorOf = (field: Field) => (invalid === field ? messages[field] : undefined);
  const described = (field: Field) => (invalid === field ? `${fieldId}-${field}-error` : undefined);

  return (
    <form
      ref={form}
      noValidate
      className="mt-8 space-y-8"
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <CategoryOptions value={category} onChange={setCategory} describedBy={described("category")} />
      <FieldError id={`${fieldId}-category-error`} message={errorOf("category")} />
      {category && <CategoryGuidance category={category} />}
      <ModeOptions value={mode} onChange={setMode} describedBy={described("mode")} />
      <FieldError id={`${fieldId}-mode-error`} message={errorOf("mode")} />
      {blocked
        ? <ReportAccountStep account={account} />
        : (
            <>
              {mode === "identified" && <NameField id={`${fieldId}-name`} value={name} error={errorOf("name")} onChange={setName} />}
              <TextField id={`${fieldId}-text`} value={text} error={errorOf("text")} onChange={setText} />
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
              <Button type="submit" className="min-h-11" disabled={sending}>{sending ? "Enviando…" : "Enviar denúncia"}</Button>
            </>
          )}
    </form>
  );
}
