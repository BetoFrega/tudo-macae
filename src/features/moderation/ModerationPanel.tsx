"use client";

import { useId, useState } from "react";
import type { ModerationHide } from "@tudomacae/ads/types";
import { moderationReasonLimit, type ModerationTargetKind } from "@tudomacae/advertiser-identity/moderation";
import { formatSaoPauloDateTime } from "@tudomacae/civil-time";
import { Button } from "@tudomacae/react-primitives/button";
import { Label } from "@tudomacae/react-primitives/label";
import { Textarea } from "@tudomacae/react-primitives/textarea";
import { moderate } from "./actions";
import { ModerationBadge } from "./ModerationBadge";
import { useModerationForm } from "./useModerationForm";

const copy = {
  business: { noun: "negócio", hint: "Os anúncios dele saem do site junto. Quem administra ainda vê e edita tudo na conta." },
  ad: { noun: "anúncio", hint: "Quem publicou ainda vê e edita o anúncio na conta." },
};
type Decision = Parameters<typeof moderate>[0];

function decisions(noun: string, moderation: ModerationHide | undefined): { value: Decision; label: string; confirmed: string; variant: "default" | "outline" | "destructive" }[] {
  if (!moderation) return [{ value: "hide", label: `Ocultar ${noun}`, confirmed: `O ${noun} foi ocultado.`, variant: "destructive" }];
  return [
    { value: "restore", label: `Restaurar ${noun}`, confirmed: `O ${noun} foi restaurado.`, variant: "default" },
    ...(moderation.review ? [{ value: "keep" as const, label: "Manter oculto", confirmed: `Pedido respondido. O ${noun} continua oculto.`, variant: "outline" as const }] : []),
  ];
}

/** Every decision needs a reason because the owner receives it and the history keeps it. */
export function ModerationPanel({ kind, id, moderation, hasOwner }: { kind: ModerationTargetKind; id: string; moderation?: ModerationHide | undefined; hasOwner: boolean }) {
  const { pending, error, confirmation, confirmationRef, submit } = useModerationForm();
  const [reason, setReason] = useState("");
  const [invalid, setInvalid] = useState(false);
  const fieldId = useId();
  const { noun, hint } = copy[kind];

  async function decide(decision: ReturnType<typeof decisions>[number]) {
    if (!reason.trim()) {
      setInvalid(true);
      document.getElementById(fieldId)?.focus();
      return;
    }
    if (await submit(decision.value, () => moderate(decision.value, { kind, id, reason }), decision.confirmed)) setReason("");
  }

  return (
    <section
      aria-labelledby={`${fieldId}-heading`}
      className="space-y-4 rounded-lg border border-border p-4"
    >
      <div className="flex flex-wrap items-center gap-3">
        <h3 id={`${fieldId}-heading`} className="text-lg font-semibold">Visibilidade no site</h3>
        {moderation && <ModerationBadge />}
      </div>
      {moderation
        ? (
            <dl className="
              grid gap-x-4 gap-y-1
              sm:grid-cols-[auto_1fr]
            "
            >
              <dt className="font-medium">Oculto desde</dt>
              <dd>{formatSaoPauloDateTime(moderation.hiddenAt)}</dd>
              <dt className="font-medium">Motivo</dt>
              <dd className="wrap-anywhere whitespace-pre-line">{moderation.reason}</dd>
              {moderation.review && (
                <>
                  <dt className="font-medium">Pedido de revisão</dt>
                  <dd className="wrap-anywhere whitespace-pre-line">
                    {formatSaoPauloDateTime(moderation.review.requestedAt)}
                    {": "}
                    {moderation.review.message}
                  </dd>
                </>
              )}
            </dl>
          )
        : (
            <p className="max-w-prose text-muted-foreground">
              Ocultar tira o
              {" "}
              {noun}
              {" "}
              do site até você restaurar.
              {" "}
              {hint}
            </p>
          )}
      <div className="space-y-2">
        <Label htmlFor={fieldId}>Motivo</Label>
        <Textarea
          id={fieldId}
          value={reason}
          maxLength={moderationReasonLimit}
          required
          aria-invalid={invalid || undefined}
          aria-describedby={`${fieldId}-hint${invalid ? ` ${fieldId}-error` : ""}`}
          onChange={(event) => {
            setReason(event.target.value);
            setInvalid(false);
          }}
        />
        <p id={`${fieldId}-hint`} className="text-sm text-muted-foreground">
          {hasOwner ? "O dono recebe este motivo por e-mail. Não cite quem denunciou." : `Este ${noun} não tem dono, então ninguém será avisado. O motivo fica no histórico.`}
        </p>
        {invalid && (
          <p
            id={`${fieldId}-error`}
            role="alert"
            className="text-sm text-destructive"
          >
            Informe o motivo.
          </p>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <p
        ref={confirmationRef}
        tabIndex={-1}
        role="status"
        className="
          text-sm font-medium text-primary
          empty:hidden
        "
      >
        {confirmation}
      </p>
      <div className="flex flex-wrap gap-3">
        {decisions(noun, moderation).map(decision => (
          <Button
            key={decision.value}
            type="button"
            variant={decision.variant}
            className="min-h-11"
            disabled={pending !== undefined}
            onClick={() => decide(decision)}
          >
            {pending === decision.value ? "Registrando…" : decision.label}
          </Button>
        ))}
      </div>
    </section>
  );
}
