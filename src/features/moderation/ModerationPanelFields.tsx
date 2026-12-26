"use client";

import type { ModerationHide, ModerationRule } from "@tudomacae/ads/types";
import { moderationReasonLimit, moderationRules } from "@tudomacae/advertiser-identity/moderation";
import { formatSaoPauloDateTime } from "@tudomacae/civil-time";
import { Checkbox } from "@tudomacae/react-primitives/checkbox";
import { Label } from "@tudomacae/react-primitives/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@tudomacae/react-primitives/select";
import { Textarea } from "@tudomacae/react-primitives/textarea";

export interface HideChoice { rule: ModerationRule | ""; withholdNotice: boolean }

export function HideFields({ value, onChange, invalid, canNotify, id }: { value: HideChoice; onChange: (value: HideChoice) => void; invalid: boolean; canNotify: boolean; id: string }) {
  return (
    <>
      <div className="space-y-2">
        <Label htmlFor={id}>Regra</Label>
        <Select value={value.rule} onValueChange={rule => onChange({ ...value, rule: rule as ModerationRule })}>
          <SelectTrigger
            id={id}
            className="
              w-full text-left wrap-anywhere whitespace-normal
              data-[size=default]:h-auto data-[size=default]:min-h-11
              *:data-[slot=select-value]:line-clamp-none
            "
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? `${id}-error` : undefined}
          >
            <SelectValue placeholder="Escolha a regra" />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(moderationRules).map(([rule, label]) => <SelectItem key={rule} value={rule}>{label}</SelectItem>)}
          </SelectContent>
        </Select>
        {invalid && (
          <p
            id={`${id}-error`}
            role="alert"
            className="text-sm text-destructive"
          >
            Escolha a regra.
          </p>
        )}
      </div>
      {canNotify && (
        <div className="flex items-start gap-3">
          <Checkbox id={`${id}-withhold`} className="mt-1" checked={value.withholdNotice} onCheckedChange={checked => onChange({ ...value, withholdNotice: checked === true })} />
          <Label
            htmlFor={`${id}-withhold`}
            className="block leading-normal font-normal"
          >
            Não avisar o dono, porque a lei ou uma ordem proíbe. Ele não verá a ocultação na conta.
          </Label>
        </div>
      )}
    </>
  );
}

export function HiddenDetails({ moderation, concealed }: { moderation: ModerationHide; concealed: boolean }) {
  return (
    <dl className="
      grid gap-x-4 gap-y-1
      sm:grid-cols-[auto_1fr]
    "
    >
      <dt className="font-medium">Oculto desde</dt>
      <dd>{formatSaoPauloDateTime(moderation.hiddenAt)}</dd>
      <dt className="font-medium">Regra</dt>
      <dd>{moderationRules[moderation.rule]}</dd>
      <dt className="font-medium">Motivo</dt>
      <dd className="wrap-anywhere whitespace-pre-line">{moderation.reason}</dd>
      {concealed && (
        <>
          <dt className="font-medium">Aviso</dt>
          <dd>O dono não foi avisado, porque a lei proíbe o aviso.</dd>
        </>
      )}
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
  );
}

export function ReasonField({ id, value, invalid, hint, onChange }: { id: string; value: string; invalid: boolean; hint: string; onChange: (value: string) => void }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>Motivo</Label>
      <Textarea
        id={id}
        value={value}
        maxLength={moderationReasonLimit}
        required
        aria-invalid={invalid || undefined}
        aria-describedby={`${id}-hint${invalid ? ` ${id}-error` : ""}`}
        onChange={event => onChange(event.target.value)}
      />
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">
        {hint}
      </p>
      {invalid && (
        <p
          id={`${id}-error`}
          role="alert"
          className="text-sm text-destructive"
        >
          Informe o motivo.
        </p>
      )}
    </div>
  );
}
