"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CalendarClock, CheckCircle2, Coins, Mail, Users } from "lucide-react";
import { formatSaoPauloDateTime } from "@tudomacae/civil-time";
import type { OfferNoticeQuote } from "@tudomacae/advertiser-identity/businessOfferNotice";
import { Button } from "@tudomacae/react-primitives/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@tudomacae/react-primitives/dialog";
import { sendOfferNotice } from "./actions";

const people = (count: number) => (count === 1 ? "1 pessoa" : `${count} pessoas`);
const points = (count: number) => (count === 1 ? "1 ponto" : `${count} pontos`);

/** "30/12/2026, às 15:04" in Macaé's time. */
function openingTime(epoch: number) {
  const [date, time] = formatSaoPauloDateTime(epoch).split(" ");
  return `${date}, às ${time}`;
}

function Blocked({ quote }: { quote: OfferNoticeQuote }) {
  if (quote.refusal === "no-recipients") {
    return (
      <p className="rounded-md bg-muted p-4 text-sm/relaxed">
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
      <p>{`Faltam ${points(quote.price - quote.balance)} para mandar um aviso. Cada negócio que você convidar e que publicar um anúncio vale 10 pontos.`}</p>
      <Button asChild variant="outline" className="min-h-11 w-full">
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
  const [sent, setSent] = useState<{ recipients: number; balance: number } | null>(null);
  // One key per decision to send: a retry after a lost answer repeats it, so the Worker never charges twice.
  const key = useRef<string | null>(null);
  // The result replaces the button that opened the dialog, so the keyboard focus moves to the result.
  const result = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (sent) result.current?.focus();
  }, [sent]);

  async function confirm() {
    key.current ??= crypto.randomUUID();
    setSending(true);
    setError("");
    const result = await sendOfferNotice(quote.adId, key.current);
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
    if (result.outcome === "sent") {
      setSent({ recipients: result.recipients, balance: result.balance });
      return;
    }
    key.current = null;
    if (result.outcome === "refused") setQuote(result.quote);
    else setError("O e-mail não saiu agora e seus pontos não foram usados. Tente de novo mais tarde.");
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
        <p className="text-lg font-semibold">{`Aviso enviado para ${people(sent.recipients)}`}</p>
        <p className="text-sm/relaxed">{`Saldo: ${points(sent.balance)}. O próximo aviso fica liberado em 7 dias.`}</p>
        <Button asChild className="min-h-11 w-full">
          <Link href="/minha-conta/anuncios">Voltar para Meus anúncios</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-2 gap-3">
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
        <p className="font-semibold wrap-break-word">{`Novidade de ${quote.businessTitle}: ${quote.adTitle}`}</p>
        <p className="text-muted-foreground">Com o link do anúncio e a foto, se ele tiver. Ninguém vê o e-mail de outra pessoa.</p>
      </figure>
      {quote.refusal
        ? <Blocked quote={quote} />
        : (
            <Button className="h-auto min-h-11 w-full py-2 whitespace-normal" onClick={() => setOpen(true)}>
              {`Avisar ${people(quote.recipients)} por ${points(quote.price)}`}
            </Button>
          )}
      {error && !open && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Dialog open={open} onOpenChange={value => !sending && setOpen(value)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{`Avisar ${people(quote.recipients)} por ${points(quote.price)}?`}</DialogTitle>
            <DialogDescription>
              {`Elas vão receber um e-mail com o anúncio “${quote.adTitle}”. Seu saldo fica em ${points(quote.balance - quote.price)}, e o próximo aviso libera em 7 dias.`}
            </DialogDescription>
          </DialogHeader>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter className="gap-2">
            <DialogClose asChild>
              <Button variant="outline" className="min-h-11" disabled={sending}>Cancelar</Button>
            </DialogClose>
            <Button className="min-h-11" disabled={sending} aria-busy={sending} onClick={() => void confirm()}>
              {sending ? "Enviando…" : "Avisar agora"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
