"use client";

import { useEffect, useRef, type ReactNode } from "react";
import type { WhatsappClaimProblem, WhatsappClaimSuspension, OfferedWhatsappClaim } from "@tudomacae/advertiser-identity/businessClaimWhatsapp";
import { formatPhoneNumber } from "@tudomacae/advertiser-identity/phonePresentation";
import { formatSaoPauloDateTime } from "@tudomacae/civil-time";
import { Button } from "@tudomacae/react-primitives/button";
import { WhatsAppIcon } from "@tudomacae/react-primitives/whatsapp-icon";
import { BusinessClaimSignIn } from "./BusinessClaimSignIn";
import { ClaimedBusiness } from "./ClaimedBusiness";
import { ClaimRequestSection } from "./ClaimRequestSection";
import { useWhatsappClaim, type WhatsappClaimCheck, type WhatsappClaimSession } from "./useWhatsappClaim";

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

/**
 * The other proof keeps one position in every stage, so a stage that changes by itself never discards what the person typed.
 * It starts open when it is the only way left, and hides, still filled in, while nobody is signed in.
 */
function OtherProof({ only, hidden, children }: { only: boolean; hidden: boolean; children: ReactNode }) {
  return (
    <details
      hidden={hidden}
      open={only}
      className={only
        ? undefined
        : `mt-6 border-t border-border pt-4`}
    >
      <summary
        hidden={only}
        className="
          flex min-h-11 cursor-pointer items-center font-medium text-primary
          underline underline-offset-4
        "
      >
        Não uso esse WhatsApp: enviar outra prova
      </summary>
      {!only && <p className="mt-2 text-muted-foreground">Nossa equipe confere a prova e avisa no e-mail da sua conta.</p>}
      {children}
    </details>
  );
}

function Waiting({ claim, request, check, onCheck }: {
  claim: Claim; request: Extract<Claim["request"], { status: "waiting" }>; check: WhatsappClaimCheck | undefined; onCheck: () => void;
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
        <Button asChild wrap className="min-h-11">
          <a href={conversationHref(claim, request.message)} target="_blank" rel="noopener noreferrer">
            <WhatsAppIcon aria-hidden="true" className="size-4" />
            Abrir a conversa no WhatsApp
          </a>
        </Button>
        <Button
          type="button"
          variant="outline"
          wrap
          className="min-h-11"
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
    </>
  );
}

function Start({ claim, starting, error, onStart }: { claim: Claim; starting: boolean; error: string | undefined; onStart: () => void }) {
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
      <Button type="button" wrap className="mt-4 min-h-11" onClick={onStart} aria-disabled={starting}>{starting ? "Preparando a mensagem…" : "Confirmar pelo WhatsApp"}</Button>
    </>
  );
}

function Closed({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <h3 tabIndex={-1} className="text-lg font-semibold">{title}</h3>
      <p className="mt-2">{children}</p>
    </>
  );
}

/** Why the WhatsApp path does not serve, when a review still can. */
function reviewOnly(claim: OfferedWhatsappClaim) {
  if (!claim) return { title: "A confirmação pelo WhatsApp não está disponível agora", reason: "Se você já enviou a mensagem e a página não passou para a sua conta, nossa equipe pode conferir o pedido." };
  if (claim.numbers.length === 0) return { title: "Pedir a conferência da equipe", reason: "Esta página não publica um WhatsApp que possa confirmar o pedido." };
  if (claim.request?.status === "suspended") return { title: "Este pedido precisa de conferência", reason: suspensions[claim.request.reason] };
  return undefined;
}

type Stage = Exclude<WhatsappClaimSession, "active"> | "owner" | "unavailable" | "review" | "waiting" | "expired" | "none";

function stageOf(claim: OfferedWhatsappClaim): Stage {
  if (!claim) return "review";
  if (claim.owner) return "owner";
  if (!claim.claimable) return "unavailable";
  if (claim.numbers.length === 0 || claim.request?.status === "suspended") return "review";
  return claim.request?.status ?? "none";
}

function focusIsGone() {
  const focused = document.activeElement;
  // A control that was just hidden may still hold the focus until the next paint.
  return !focused || focused === document.body || focused.closest("[hidden]") !== null;
}

/** Moves focus to the new stage only when the control that had it is gone; otherwise the change is announced where the person is. */
function useStageFocus(stage: Stage) {
  const regionRef = useRef<HTMLDivElement>(null);
  const announcementRef = useRef<HTMLParagraphElement>(null);
  const shown = useRef(stage);
  useEffect(() => {
    if (shown.current === stage) return;
    shown.current = stage;
    const heading = regionRef.current?.querySelector("h3");
    const gone = focusIsGone();
    if (announcementRef.current) announcementRef.current.textContent = gone ? "" : [heading, heading?.nextElementSibling].map(part => part?.textContent).join(". ");
    if (gone) heading?.focus();
  }, [stage]);
  return { regionRef, announcementRef };
}

/** What the session needs before the request can be shown again. */
function SessionPause({ session, onResume }: { session: Exclude<WhatsappClaimSession, "active">; onResume: () => void }) {
  if (session === "ended") {
    return (
      <>
        <Closed title="Você saiu da sua conta">Entre de novo com a mesma conta para continuar este pedido. O que você já preencheu volta, e uma mensagem enviada continua valendo.</Closed>
        <BusinessClaimSignIn onSignedIn={onResume} />
      </>
    );
  }
  if (session === "restoring") return <Closed title="Retomando o seu pedido">Estamos consultando a situação dele.</Closed>;
  return (
    <>
      <Closed title="Não foi possível retomar o pedido">Tente de novo em alguns instantes.</Closed>
      <Button type="button" wrap className="mt-4 min-h-11" onClick={onResume}>Tentar de novo</Button>
    </>
  );
}

/** The page takes no more requests: how to claim, the other proof and any notice of an earlier request no longer apply. */
const isSettled = (stage: Stage) => stage === "owner" || stage === "unavailable";

/** How the claim works follows the way that is open now. */
function stepsOf(stage: Stage, steps: { whatsapp: ReactNode; review: ReactNode }) {
  if (isSettled(stage)) return null;
  return stage === "review" ? steps.review : steps.whatsapp;
}

/**
 * Takes the page with a message from its published WhatsApp.
 * It belongs to one account: render it with `accountId` as its key, so another account never finds what this one typed.
 * `notice` tells of the account's reviewed request and holds while the page takes requests; `reviewForm`, absent while one is under review, asks for one.
 */
export function WhatsappClaim({ business, accountId, initial, steps, notice, reviewForm }: {
  business: { id: string; title: string }; accountId: string; initial: Claim; steps: { whatsapp: ReactNode; review: ReactNode }; notice?: ReactNode; reviewForm?: ReactNode;
}) {
  const { claim, session, resume, check, checkNow, start, starting, startError } = useWhatsappClaim({ businessId: business.id, accountId, initial });
  const stage = session === "active" ? stageOf(claim) : session;
  const { regionRef, announcementRef } = useStageFocus(stage);

  function content() {
    if (session !== "active") return <SessionPause session={session} onResume={resume} />;
    if (claim?.owner) return <ClaimedBusiness business={business} Heading="h3" />;
    if (stage === "unavailable") return <Closed title="Esta página não pode mais ser assumida por aqui">Outra conta assumiu a página, ou ela saiu do site. O pedido pelo WhatsApp não teve efeito. Volte para a página do negócio para ver como ela está.</Closed>;
    const review = reviewOnly(claim);
    if (review) {
      return (
        <Closed title={review.title}>
          {review.reason}
          {reviewForm ? " Envie uma prova abaixo." : ""}
          {" Até a decisão, a página continua como está."}
        </Closed>
      );
    }
    if (!claim) return null;
    if (claim.request?.status === "waiting") return <Waiting claim={claim} request={claim.request} check={check} onCheck={checkNow} />;
    return <Start claim={claim} starting={starting} error={startError} onStart={start} />;
  }
  return (
    <>
      {stepsOf(stage, steps)}
      <ClaimRequestSection>
        <div ref={regionRef} className="mt-4">
          {session === "active" && !isSettled(stage) && notice}
          <div className={notice ? "mt-4" : undefined}>{content()}</div>
          <p ref={announcementRef} role="status" className="sr-only" />
          {reviewForm && !isSettled(stage) && <OtherProof only={stage === "review"} hidden={session !== "active"}>{reviewForm}</OtherProof>}
        </div>
      </ClaimRequestSection>
    </>
  );
}
