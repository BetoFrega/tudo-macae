"use client";

import { useId, useState } from "react";
import type { ModerationHide } from "@tudomacae/ads/types";
import { isHideConcealed, type ModerationTargetKind } from "@tudomacae/advertiser-identity/moderation";
import { Button } from "@tudomacae/react-primitives/button";
import { clearHiddenPhotos, moderate } from "./actions";
import { ModerationBadge } from "./ModerationBadge";
import { HiddenDetails, HideFields, ReasonField, type HideChoice } from "./ModerationPanelFields";
import { PhotoPurgeStatus } from "./PhotoPurgeStatus";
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

const isNoticeWithheld = (moderation: ModerationHide | undefined) => moderation?.noticeWithheld === true;

function isOwnerUntold(moderation: ModerationHide | undefined, businessModeration: ModerationHide | undefined, hide: HideChoice) {
  return moderation ? isHideConcealed(moderation, businessModeration) : isNoticeWithheld(businessModeration) || hide.withholdNotice;
}

function reasonHint(noun: string, hasOwner: boolean, withheld: boolean, hiding: boolean) {
  if (!hasOwner) return `Este ${noun} não tem dono, então ninguém será avisado. O motivo fica no histórico.`;
  if (withheld) return "O dono não será avisado. O motivo fica só no histórico.";
  return `O dono recebe este motivo por e-mail. ${hiding ? "Diga qual parte do conteúdo violou a regra e não cite" : "Não cite"} quem denunciou.`;
}

/** Every decision needs a reason because the owner receives it and the history keeps it. `businessModeration`: the hide of the ad's Negócio, which may forbid telling the owner about the ad too. */
export function ModerationPanel({ kind, id, moderation, canHide, hasOwner, businessModeration }: { kind: ModerationTargetKind; id: string; moderation?: ModerationHide | undefined; canHide: boolean; hasOwner: boolean; businessModeration?: ModerationHide | undefined }) {
  const { pending, error, confirmation, confirmationRef, submit } = useModerationForm();
  const [reason, setReason] = useState("");
  const [hide, setHide] = useState<HideChoice>({ rule: "", withholdNotice: false });
  const [invalid, setInvalid] = useState<"rule" | "reason">();
  const fieldId = useId();
  const { noun, hint } = copy[kind];
  const businessWithheld = isNoticeWithheld(businessModeration);
  const withheld = isOwnerUntold(moderation, businessModeration, hide);

  function missingField(decision: Decision) {
    if (decision === "hide" && !hide.rule) return "rule";
    return reason.trim() ? undefined : "reason";
  }

  async function decide(decision: ReturnType<typeof decisions>[number]) {
    const missing = missingField(decision.value);
    setInvalid(missing);
    if (missing) {
      document.getElementById(missing === "rule" ? `${fieldId}-rule` : fieldId)?.focus();
      return;
    }
    const input = { kind, id, reason, ...(decision.value === "hide" ? hide : {}) };
    if (await submit(decision.value, () => moderate(decision.value, input), decision.confirmed)) {
      setReason("");
      setHide({ rule: "", withholdNotice: false });
    }
  }

  const status = (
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
  );
  // Restoring while new hides are off leaves only the confirmation.
  if (!moderation && !canHide) return confirmation ? status : null;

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
            <HiddenDetails moderation={moderation} concealed={withheld} />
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
      <PhotoPurgeStatus moderation={moderation} pending={pending} onRetry={() => submit("photos", () => clearHiddenPhotos({ kind, id }), "Nova tentativa iniciada.")} />
      {!moderation && (
        <HideFields
          id={`${fieldId}-rule`}
          value={hide}
          invalid={invalid === "rule"}
          canNotify={hasOwner && !businessWithheld}
          onChange={(value) => {
            setHide(value);
            setInvalid(undefined);
          }}
        />
      )}
      <ReasonField
        id={fieldId}
        value={reason}
        invalid={invalid === "reason"}
        hint={reasonHint(noun, hasOwner, withheld, !moderation)}
        onChange={(value) => {
          setReason(value);
          setInvalid(undefined);
        }}
      />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {status}
      <div className="flex flex-wrap gap-3">
        {decisions(noun, moderation).map(decision => (
          <Button
            key={decision.value}
            type="button"
            variant={decision.variant}
            wrap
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
