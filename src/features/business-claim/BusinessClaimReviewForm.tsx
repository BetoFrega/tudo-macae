"use client";

import { useActionState, useId, useState } from "react";
import { Button } from "@tudomacae/react-primitives/button";
import { Label } from "@tudomacae/react-primitives/label";
import { Textarea } from "@tudomacae/react-primitives/textarea";
import { useAnnounceDecision } from "./BusinessClaimDecisions";
import { reviewBusinessClaim } from "./actions";
import type { BusinessClaimReviewState } from "./formState";

const initial: BusinessClaimReviewState = { status: "idle" };

function FieldError({ id, message }: { id: string; message: string | undefined }) {
  return message ? <p id={id} className="text-sm text-destructive">{message}</p> : null;
}

/** Each claim offers the call plus the check that fits its own evidence; a contest offers only the call. The domain refuses any other pairing. */
function VerificationChoice({ id, evidence, contest, error }: { id: string; evidence: "cnpj" | "photos"; contest: boolean; error: string | undefined }) {
  return (
    <fieldset className="space-y-2" aria-describedby={error ? `${id}-verification-error` : undefined}>
      <legend className="font-medium">Como você confirmou que a pessoa responde pelo negócio?</legend>
      <label className="flex min-h-11 items-center gap-2">
        <input type="radio" name="verification" value="published_contact_call" required />
        {contest
          ? "Liguei para o telefone que o negócio publicava antes de ser assumido e ele confirmou o pedido"
          : "Liguei para o telefone publicado na página e o negócio confirmou o pedido"}
      </label>
      {!contest && (evidence === "cnpj"
        ? (
            <label className="flex min-h-11 items-center gap-2">
              <input type="radio" name="verification" value="cnpj_registry_match" />
              O e-mail ou o telefone do CNPJ na Receita batem com os da conta
            </label>
          )
        : (
            <label className="flex min-h-11 items-center gap-2">
              <input type="radio" name="verification" value="photo_evidence_match" />
              A foto mostra, legíveis: documento com o nome informado como titular, o nome do negócio ou o telefone publicado, e o bilhete com o e-mail desta conta e data recente
            </label>
          ))}
      <FieldError id={`${id}-verification-error`} message={error} />
    </fieldset>
  );
}

function RejectionReason({ id, error }: { id: string; error: string | undefined }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={`${id}-reason`}>Motivo, que a pessoa vai ler</Label>
      <Textarea
        id={`${id}-reason`}
        name="reason"
        required
        maxLength={300}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-reason-error` : undefined}
      />
      <FieldError id={`${id}-reason-error`} message={error} />
    </div>
  );
}

const outcomeLabels = { approved: "Aprovar e transferir a página", rejected: "Recusar" } as const;
/** Both decisions e-mail the claimant. */
const reviewedMessage = (outcome: "approved" | "rejected", person: string, title: string) => outcome === "approved"
  ? `Pedido aprovado. ${title} agora é de ${person}. A pessoa recebe um e-mail com a decisão.`
  : `Pedido de ${person} para assumir ${title} recusado. A pessoa recebe um e-mail com o motivo.`;

/** Nothing is preselected because approval hands the page over; approval requires naming how control was confirmed and rejection a reason the claimant will read. */
export function BusinessClaimReviewForm({ businessId, title, person, claimId, evidence, contest = false, revision, operationId }: { businessId: string; title: string; person: string; claimId: string; evidence: "cnpj" | "photos"; contest?: boolean; revision: number; operationId: string }) {
  const announce = useAnnounceDecision();
  const [state, action, pending] = useActionState(async (previous: BusinessClaimReviewState, form: FormData) => {
    const result = await reviewBusinessClaim(previous, form);
    if (result.status === "reviewed") announce(reviewedMessage(result.outcome, person, title || "o negócio"));
    return result;
  }, initial);
  const [outcome, setOutcome] = useState<"approved" | "rejected">();
  const id = useId();
  if (state.status === "reviewed") return null;
  const errors = state.status === "error" ? state.fieldErrors : {};
  const approving = outcome === "approved";
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="businessId" value={businessId} />
      <input type="hidden" name="claimId" value={claimId} />
      <input type="hidden" name="expectedRevision" value={revision} />
      <input type="hidden" name="operationId" value={operationId} />
      {state.status === "error" && (
        <p
          role="alert"
          className="font-medium text-destructive"
        >
          {state.message}
        </p>
      )}
      <fieldset className="space-y-2">
        <legend className="font-medium">Decisão</legend>
        {(["approved", "rejected"] as const).map(value => (
          <label key={value} className="flex min-h-11 items-center gap-2">
            <input type="radio" name="outcome" value={value} checked={outcome === value} onChange={() => setOutcome(value)} />
            {outcomeLabels[value]}
          </label>
        ))}
      </fieldset>
      {outcome && (
        <>
          {approving ? <VerificationChoice id={id} evidence={evidence} contest={contest} error={errors.verification} /> : <RejectionReason id={id} error={errors.reason} />}
          <Button type="submit" className="min-h-11" variant={approving ? "default" : "destructive"} disabled={pending}>
            {pending ? "Registrando…" : approving ? "Aprovar" : "Recusar"}
          </Button>
        </>
      )}
    </form>
  );
}
