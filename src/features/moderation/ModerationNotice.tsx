"use client";

import Link from "next/link";
import { useId, useState } from "react";
import type { ModerationHide } from "@tudomacae/ads/types";
import { moderationReviewLimit, moderationRules, type ModerationTargetKind } from "@tudomacae/advertiser-identity/moderation";
import { formatSaoPauloDate } from "@tudomacae/civil-time";
import { Button } from "@tudomacae/react-primitives/button";
import { Label } from "@tudomacae/react-primitives/label";
import { Textarea } from "@tudomacae/react-primitives/textarea";
import { requestModerationReview } from "./actions";
import { useModerationForm } from "./useModerationForm";

const box = "space-y-3 rounded-md border border-destructive/40 bg-destructive/5 p-[min(0.75rem,12px)] text-sm/relaxed";

function ReviewForm({ sending, onSend, onCancel }: { sending: boolean; onSend: (message: string) => void; onCancel: () => void }) {
  const [message, setMessage] = useState("");
  const [invalid, setInvalid] = useState(false);
  const fieldId = useId();
  return (
    <form
      noValidate
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (message.trim()) return onSend(message);
        setInvalid(true);
        document.getElementById(fieldId)?.focus();
      }}
    >
      <Label htmlFor={fieldId}>Por que deve voltar para o site?</Label>
      <Textarea
        id={fieldId}
        autoFocus
        required
        value={message}
        maxLength={moderationReviewLimit}
        className="bg-background"
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? `${fieldId}-error` : undefined}
        onChange={(event) => {
          setMessage(event.target.value);
          setInvalid(false);
        }}
      />
      {invalid && (
        <p
          id={`${fieldId}-error`}
          role="alert"
          className="text-destructive"
        >
          Explique por que a publicação deve voltar.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" wrap className="min-h-11" disabled={sending}>{sending ? "Enviando…" : "Enviar pedido"}</Button>
        <Button type="button" variant="ghost" wrap className="min-h-11" disabled={sending} onClick={onCancel}>Cancelar</Button>
      </div>
    </form>
  );
}

function ReviewRequest({ kind, id, title, review }: { kind: ModerationTargetKind; id: string; title: string; review: ModerationHide["review"] }) {
  const { pending, error, confirmation, confirmationRef, submit } = useModerationForm();
  const [step, setStep] = useState<"closed" | "open" | "cancelled">("closed");
  const status = review ? `Você pediu revisão em ${formatSaoPauloDate(review.requestedAt)}. Vamos responder por e-mail.` : confirmation;
  async function send(message: string) {
    if (await submit("review", () => requestModerationReview({ kind, id, message }), "Pedido enviado. Você vai receber a resposta por e-mail.")) setStep("closed");
  }
  return (
    <>
      {step === "open" && <ReviewForm sending={pending !== undefined} onSend={send} onCancel={() => setStep("cancelled")} />}
      {step !== "open" && !status && (
        <Button type="button" variant="outline" wrap className="min-h-11" autoFocus={step === "cancelled"} aria-label={`Pedir revisão: ${title}`} onClick={() => setStep("open")}>
          Pedir revisão
        </Button>
      )}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <p
        ref={confirmationRef}
        tabIndex={-1}
        role="status"
        className="
          font-medium wrap-anywhere
          empty:hidden
        "
      >
        {status}
      </p>
    </>
  );
}

/** Tells the owner why the content left the site and lets them ask an administrator to look again. */
export function ModerationNotice({ kind, id, title, moderation }: { kind: ModerationTargetKind; id: string; title: string; moderation: ModerationHide }) {
  return (
    <div className={box}>
      <p className="font-semibold">
        {kind === "ad" ? "Anúncio oculto pela administração" : "Negócio e anúncios ocultos pela administração"}
      </p>
      <p>
        {`Regra: ${moderationRules[moderation.rule]}. `}
        <Link
          href="/termos-e-condicoes"
          className="underline underline-offset-4"
        >
          Leia os Termos
        </Link>
      </p>
      <p className="wrap-anywhere whitespace-pre-line">{`Motivo: ${moderation.reason}`}</p>
      <ReviewRequest kind={kind} id={id} title={title} review={moderation.review} />
    </div>
  );
}

/** The ad itself was not hidden; the review belongs to its Negócio. */
export function BusinessHiddenNotice() {
  return (
    <div className={box}>
      <p className="font-semibold">Fora do site porque o negócio está oculto</p>
      <p>
        Peça a revisão do negócio em
        {" "}
        <Link
          href="/minha-conta/perfis"
          className="underline underline-offset-4"
        >
          Meus negócios
        </Link>
        .
      </p>
    </div>
  );
}
