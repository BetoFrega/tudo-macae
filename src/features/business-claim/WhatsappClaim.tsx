"use client";

import { useEffect, useRef, type ReactNode } from "react";
import type { WhatsappClaimProblem, WhatsappClaimSuspension, OfferedWhatsappClaim } from "@tudomacae/advertiser-identity/businessClaimWhatsapp";
import { formatPhoneNumber } from "@tudomacae/advertiser-identity/phonePresentation";
import { formatSaoPauloDateTime } from "@tudomacae/civil-time";
import { Button } from "@tudomacae/react-primitives/button";
import { WhatsAppIcon } from "@tudomacae/react-primitives/whatsapp-icon";
import { ClaimedBusiness } from "./ClaimedBusiness";
import { useWhatsappClaim, type WhatsappClaimCheck } from "./useWhatsappClaim";

type Claim = NonNullable<OfferedWhatsappClaim>;

const problems: Record<WhatsappClaimProblem, string> = {
  other_number: "A mensagem chegou de outro número. Envie de novo pelo WhatsApp publicado nesta página ou use outra prova.",
  unidentified_sender: "A mensagem chegou, mas o WhatsApp não nos informou o número de quem enviou. Isso acontece com quem usa nome de usuário. Use outra prova para continuar.",
  edited_message: "A mensagem chegou com o texto diferente. Abra a conversa de novo e envie sem mudar nada.",
};

/** Another person's request is never revealed. */
const suspensions: Record<WhatsappClaimSuspension, string> = {
  shared_number: "O WhatsApp desta página também aparece em outra página do site. Por segurança, nossa equipe confere este pedido.",
  contact_changed: "O contato desta página mudou durante o seu pedido. Por segurança, nossa equipe confere este pedido.",
  competing_claim: "Não podemos liberar esta página só pelo WhatsApp. Por segurança, nossa equipe confere este pedido.",
};

const checks: Record<WhatsappClaimCheck, string> = {
  checking: "Verificando…",
  not_received: "Ainda não recebemos uma mensagem que confirme o pedido.",
  failed: "Não foi possível verificar agora. Tente de novo em alguns instantes.",
};

function publishedNumbers(numbers: string[]) {
  return new Intl.ListFormat("pt-BR", { type: "disjunction" }).format(numbers.map(number => formatPhoneNumber(number.replace(/\D/gu, "").replace(/^55(?=\d{10,11}$)/u, ""))));
}

/** 55 22 3188-0088 as people read it. */
const receiverNumber = (receiver: string) => formatPhoneNumber(receiver.replace(/^55/u, ""));

function conversationHref({ receiver }: Claim, message: string) {
  const url = new URL(`/${receiver}`, "https://wa.me");
  url.searchParams.set("text", message);
  return url.href;
}

function Step({ title, state, children }: { title: string; state: string; children: ReactNode }) {
  return (
    <li className="pl-1">
      <p className="font-medium">
        {title}
        {": "}
        <span className="font-normal text-muted-foreground">{state}</span>
      </p>
      <p className="text-sm text-muted-foreground">{children}</p>
    </li>
  );
}

function OtherProof({ children }: { children: ReactNode }) {
  return (
    <details className="mt-6 border-t border-border pt-4">
      <summary className="
        flex min-h-11 cursor-pointer items-center font-medium text-primary
        underline underline-offset-4
      "
      >
        Não uso esse WhatsApp: enviar outra prova
      </summary>
      <p className="mt-2 text-muted-foreground">Nossa equipe confere a prova e avisa no e-mail da sua conta.</p>
      {children}
    </details>
  );
}

function Waiting({ claim, request, check, onCheck, reviewForm }: {
  claim: Claim; request: Extract<Claim["request"], { status: "waiting" }>; check: WhatsappClaimCheck | undefined; onCheck: () => void; reviewForm: ReactNode;
}) {
  return (
    <>
      <h3 tabIndex={-1} className="text-lg font-semibold">Envie a mensagem para confirmar</h3>
      {request.problem && (
        <p
          role="alert"
          className="
            mt-3 rounded-lg border border-destructive p-4 font-medium
            text-destructive
          "
        >
          {problems[request.problem]}
        </p>
      )}
      <p className="mt-2">
        Abra a conversa no aparelho que usa o WhatsApp
        {" "}
        <strong>{publishedNumbers(claim.numbers)}</strong>
        {" "}
        e toque em enviar. O texto já vai pronto; não mude nada.
      </p>
      <figure className="mt-4 rounded-lg bg-muted p-4 text-sm">
        <figcaption className="font-medium">
          Mensagem para o Tudo Macaé,
          {" "}
          {receiverNumber(claim.receiver)}
        </figcaption>
        <blockquote className="mt-1 wrap-anywhere">{request.message}</blockquote>
      </figure>
      <div className="
        mt-4 flex flex-col gap-3
        sm:flex-row
      "
      >
        <Button asChild className="h-auto min-h-11 whitespace-normal">
          <a href={conversationHref(claim, request.message)} target="_blank" rel="noopener noreferrer">
            <WhatsAppIcon aria-hidden="true" className="size-4" />
            Abrir a conversa no WhatsApp
          </a>
        </Button>
        <Button
          type="button"
          variant="outline"
          className="h-auto min-h-11 whitespace-normal"
          onClick={onCheck}
          aria-disabled={check === "checking"}
        >
          Já enviei, verificar agora
        </Button>
      </div>
      <p role="status" className="mt-3 text-sm">{check ? checks[check] : ""}</p>
      <ol className="mt-3 list-decimal space-y-3 pl-6">
        <Step title="Mensagem enviada por você" state="falta receber">Abrir a conversa não basta: a mensagem precisa ser enviada.</Step>
        <Step title="Confirmação no site" state="aguardando a mensagem">Esta página verifica sozinha. O resultado aparece aqui, não na conversa.</Step>
        <Step title="Edição liberada" state="só depois da confirmação">Até lá, a página continua como está.</Step>
      </ol>
      <p className="mt-4 text-sm text-muted-foreground">
        Este pedido vale até
        {" "}
        {formatSaoPauloDateTime(request.expiresAt)}
        . Você pode sair e voltar por “Acompanhar pedido”, na página do negócio.
      </p>
      <OtherProof>{reviewForm}</OtherProof>
    </>
  );
}

function Start({ claim, starting, error, onStart, reviewForm }: { claim: Claim; starting: boolean; error: string | undefined; onStart: () => void; reviewForm: ReactNode }) {
  return (
    <>
      <h3 tabIndex={-1} className="text-lg font-semibold">Confirmar pelo WhatsApp publicado</h3>
      {claim.request?.status === "expired" && (
        <p className="mt-2 rounded-lg border border-border p-4">
          O pedido pelo WhatsApp venceu sem confirmação. A página continua como estava. Você pode começar de novo.
        </p>
      )}
      <p className="mt-2">
        Se você usa o WhatsApp
        {" "}
        <strong>{publishedNumbers(claim.numbers)}</strong>
        , envie uma mensagem pronta para o Tudo Macaé. Não cobramos nada, e a página passa para a sua conta assim que a mensagem chegar.
      </p>
      {error && <p role="alert" className="mt-3 font-medium text-destructive">{error}</p>}
      <Button type="button" className="mt-4 h-auto min-h-11 whitespace-normal" onClick={onStart} aria-disabled={starting}>{starting ? "Preparando a mensagem…" : "Confirmar pelo WhatsApp"}</Button>
      <OtherProof>{reviewForm}</OtherProof>
    </>
  );
}

function ReviewOnly({ title, reason, children }: { title: string; reason: string; children: ReactNode }) {
  return (
    <>
      <h3 tabIndex={-1} className="text-lg font-semibold">{title}</h3>
      <p className="mt-2">
        {reason}
        {" "}
        Envie uma prova abaixo. Até a decisão, a página continua como está.
      </p>
      {children}
    </>
  );
}

/** Takes the page with a message from its published WhatsApp; `reviewForm` asks for a review when that path does not serve. */
export function WhatsappClaim({ business, initial, reviewForm }: { business: { id: string; title: string }; initial: Claim; reviewForm: ReactNode }) {
  const { claim, check, checkNow, start, starting, startError } = useWhatsappClaim(business.id, initial);
  const regionRef = useRef<HTMLDivElement>(null);
  const stage = claim.owner ? "owner" : claim.request?.status ?? "none";
  const shown = useRef(stage);
  useEffect(() => {
    // A new stage replaces the control the person was using, so focus moves to what replaced it.
    if (shown.current === stage) return;
    shown.current = stage;
    regionRef.current?.querySelector("h3")?.focus();
  }, [stage]);

  function content() {
    if (claim.owner) return <ClaimedBusiness business={business} Heading="h3" />;
    if (claim.numbers.length === 0) return <ReviewOnly title="Pedir a conferência da equipe" reason="Esta página não publica um WhatsApp que possa confirmar o pedido.">{reviewForm}</ReviewOnly>;
    if (claim.request?.status === "suspended") return <ReviewOnly title="Este pedido precisa de conferência" reason={suspensions[claim.request.reason]}>{reviewForm}</ReviewOnly>;
    if (claim.request?.status === "waiting") return <Waiting claim={claim} request={claim.request} check={check} onCheck={checkNow} reviewForm={reviewForm} />;
    return <Start claim={claim} starting={starting} error={startError} onStart={start} reviewForm={reviewForm} />;
  }
  return <div ref={regionRef} className="mt-4">{content()}</div>;
}
