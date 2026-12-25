"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import Link from "next/link";
import { CalendarClock, CheckCircle2, Coins, Mail, Users } from "lucide-react";
import { formatSaoPauloDateTime } from "@tudomacae/civil-time";
import type { OfferNoticeQuote } from "@tudomacae/advertiser-identity/businessOfferNotice";
import { Button } from "@tudomacae/react-primitives/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@tudomacae/react-primitives/dialog";
import { sendOfferNotice } from "./actions";

const people = (count: number) => (count === 1 ? "1 pessoa" : `${count} pessoas`);
const points = (count: number) => (count === 1 ? "1 ponto" : `${count} pontos`);

/** "30/12/2026, às 15:04" in Macaé's time. */
function openingTime(epoch: number) {
  const [date, time] = formatSaoPauloDateTime(epoch).split(" ");
  return `${date}, às ${time}`;
}

/** Focusable, because it replaces the button that opened the dialog when a send is refused. */
function Blocked({ quote, focusTarget }: { quote: OfferNoticeQuote; focusTarget: RefObject<HTMLDivElement | null> }) {
  return (
    <div
      ref={focusTarget}
      tabIndex={-1}
      className="
        focus-visible:outline-2 focus-visible:outline-offset-2
        focus-visible:outline-ring
      "
    >
      <Refusal quote={quote} />
    </div>
  );
}

function Refusal({ quote }: { quote: OfferNoticeQuote }) {
  // The same words for any moderation hide: the owner may not know of it, and the reason stays with moderation.
  if (quote.refusal === "unavailable") {
    return <p className="rounded-md bg-muted p-4 text-sm/relaxed">Este anúncio não pode ser avisado agora.</p>;
  }
  if (quote.refusal === "already-announced") {
    return <p className="rounded-md bg-muted p-4 text-sm/relaxed">Você já avisou quem favoritou sobre este anúncio. Cada anúncio pode ser avisado uma vez.</p>;
  }
  if (quote.refusal === "not-new") {
    return <p className="rounded-md bg-muted p-4 text-sm/relaxed">O aviso é para anúncios novos, publicados nos últimos 7 dias. Publique um anúncio novo para avisar quem favoritou.</p>;
  }
  if (quote.refusal === "no-recipients") {
    return (
      <p className="rounded-md bg-muted p-4 text-sm/relaxed wrap-anywhere">
        {`Ainda não há quem receber este aviso. Ele chega a quem favoritou ${quote.businessTitle} e aceitou receber ofertas por e-mail. Peça aos seus clientes para tocar em “Favoritar” na página do seu negócio.`}
      </p>
    );
  }
  if (quote.refusal === "weekly-limit") {
    return (
      <p className="flex gap-3 rounded-md bg-muted p-4 text-sm/relaxed">
        <CalendarClock
          aria-hidden="true"
          className="mt-0.5 size-5 shrink-0 text-primary"
        />
        <span>
          {"Você já mandou o aviso desta semana. "}
          <strong>{`Próximo aviso liberado em ${openingTime(quote.nextAvailableAt!)}.`}</strong>
        </span>
      </p>
    );
  }
  return (
    <div className="space-y-3 rounded-md bg-muted p-4 text-sm/relaxed">
      <p>{`Faltam ${points(quote.price - quote.balance)} para mandar um aviso. Cada negócio que você convidar e que tiver WhatsApp e um anúncio publicado vale 10 pontos.`}</p>
      <Button asChild wrap variant="outline" className="min-h-11 w-full">
        <Link href="/minha-conta/perfis">Convidar negócios</Link>
      </Button>
    </div>
  );
}

export function OfferNoticePanel({ quote: initial }: { quote: OfferNoticeQuote }) {
  const [quote, setQuote] = useState(initial);
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<{ recipients: number; balance: number; finished: boolean } | null>(null);
  const [refused, setRefused] = useState(false);
  // One key per decision to send: a retry after a lost answer repeats it, so the Worker never charges twice.
  const key = useRef<string | null>(null);
  // The result or the refusal replaces the button that opened the dialog, so the keyboard focus moves to it.
  const result = useRef<HTMLDivElement>(null);
  const refusal = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (sent) result.current?.focus();
  }, [sent]);
  useEffect(() => {
    if (refused) refusal.current?.focus();
  }, [refused]);

  async function confirm() {
    key.current ??= crypto.randomUUID();
    setSending(true);
    setError("");
    // A lost transport answer is the same as an error: the dialog stays usable and the retry keeps the key.
    const result = await sendOfferNotice(quote.adId, key.current).catch(() => ({ outcome: "error" as const }));
    setSending(false);
    if (result.outcome === "error") {
      setError("Não deu para confirmar o envio. Tente de novo: se ele já tiver saído, você não paga outra vez.");
      return;
    }
    if (result.outcome === "pending") {
      setError("O envio ainda está em andamento. Tente de novo em 1 minuto para ver como terminou: você não paga outra vez.");
      return;
    }
    setOpen(false);
    if (result.outcome === "sending" || result.outcome === "sent") {
      setSent({ recipients: result.recipients, balance: result.balance, finished: result.outcome === "sent" });
      return;
    }
    key.current = null;
    if (result.outcome === "refused") {
      setQuote(result.quote);
      setRefused(true);
    }
    else setError("O envio não terminou e seus pontos voltaram. Tente de novo mais tarde.");
  }

  if (sent) {
    return (
      <div
        ref={result}
        role="status"
        tabIndex={-1}
        className="
          space-y-4 rounded-lg border border-primary/30 bg-primary/5 p-5
          focus-visible:outline-2 focus-visible:outline-offset-2
          focus-visible:outline-ring
        "
      >
        <CheckCircle2 aria-hidden="true" className="size-8 text-primary" />
        <p className="text-lg font-semibold">{sent.finished ? `Aviso enviado para ${people(sent.recipients)}` : `Enviando o aviso para ${people(sent.recipients)}`}</p>
        <p className="text-sm/relaxed">
          {`Saldo: ${points(sent.balance)}. O próximo aviso fica liberado em 7 dias.`}
          {!sent.finished && " Se nenhum e-mail puder sair, seus pontos voltam."}
        </p>
        <Button asChild wrap className="min-h-11 w-full">
          <Link href="/minha-conta/anuncios">Voltar para Meus anúncios</Link>
        </Button>
      </div>
    );
  }

  // A moderation hide shows only the neutral sentence: no introduction, balance, count or preview that promises a delivery.
  if (quote.refusal === "unavailable") return <Blocked quote={quote} focusTarget={refusal} />;

  return (
    <div className="space-y-5">
      <p className="wrap-anywhere text-muted-foreground">
        {`Mande um e-mail para quem favoritou ${quote.businessTitle} contando do anúncio “${quote.adTitle}”.`}
      </p>
      <dl className="
        grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-3
      "
      >
        <div className="rounded-lg border p-4">
          <dt className="flex items-center gap-2 text-sm text-muted-foreground">
            <Coins aria-hidden="true" className="size-4" />
            Saldo
          </dt>
          <dd className="mt-1 text-2xl font-semibold">{points(quote.balance)}</dd>
        </div>
        <div className="rounded-lg border p-4">
          <dt className="flex items-center gap-2 text-sm text-muted-foreground">
            <Users aria-hidden="true" className="size-4" />
            Vão receber
          </dt>
          <dd className="mt-1 text-2xl font-semibold">{people(quote.recipients)}</dd>
        </div>
      </dl>
      <p className="text-sm text-muted-foreground">{`Cada aviso custa ${points(quote.price)}. Você pode mandar 1 por semana.`}</p>
      <figure className="space-y-1 rounded-lg border bg-background p-4 text-sm">
        <figcaption className="flex items-center gap-2 text-muted-foreground">
          <Mail aria-hidden="true" className="size-4" />
          O e-mail que elas recebem
        </figcaption>
        <p className="font-semibold wrap-anywhere">{`Novidade de ${quote.businessTitle}: ${quote.adTitle}`}</p>
        <p className="text-muted-foreground">Com o link do anúncio e a foto, se ele tiver. Ninguém vê o e-mail de outra pessoa.</p>
      </figure>
      <Dialog open={open} onOpenChange={value => !sending && setOpen(value)}>
        {quote.refusal
          ? <Blocked quote={quote} focusTarget={refusal} />
          : (
              <DialogTrigger asChild>
                <Button wrap className="min-h-11 w-full">
                  {`Avisar ${people(quote.recipients)} por ${points(quote.price)}`}
                </Button>
              </DialogTrigger>
            )}
        {error && !open && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogContent className="
          max-h-[calc(100dvh-2rem)] grid-cols-[minmax(0,1fr)] overflow-y-auto
        "
        >
          <DialogHeader>
            <DialogTitle>{`Avisar ${people(quote.recipients)} por ${points(quote.price)}?`}</DialogTitle>
            <DialogDescription className="wrap-anywhere">
              {`Elas vão receber um e-mail com o anúncio “${quote.adTitle}”. Seu saldo fica em ${points(quote.balance - quote.price)}, e o próximo aviso libera em 7 dias.`}
            </DialogDescription>
          </DialogHeader>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter className="gap-2">
            <DialogClose asChild>
              <Button
                variant="outline"
                className="
                  min-h-11
                  aria-disabled:opacity-60
                "
                aria-disabled={sending}
                onClick={event => sending && event.preventDefault()}
              >
                Cancelar
              </Button>
            </DialogClose>
            {/* aria-disabled keeps focus on the button while sending, so a failed send leaves keyboard users in place. */}
            <Button
              className="
                min-h-11
                aria-disabled:opacity-60
              "
              aria-disabled={sending}
              aria-busy={sending}
              onClick={() => { if (!sending) void confirm(); }}
            >
              {sending ? "Enviando…" : "Avisar agora"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
