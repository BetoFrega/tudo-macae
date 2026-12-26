"use client";
import { useEffect, useRef } from "react";
import { Minus, Plus } from "lucide-react";
import { Button } from "@tudomacae/react-primitives/button";
import { WhatsAppIcon } from "@tudomacae/react-primitives/whatsapp-icon";
import { businessContactEvent } from "../../businessAnalytics";
import { interestNoteMaxLength, interestQuantityMax, interestSelection } from "../../interestSelection";
import type { OfferingPrice } from "../../offeringCatalog";
import { whatsappHref } from "../whatsappHref";
import { useIdentityIntegrations } from "./context";

export function QuantityStepper({ name, quantity, onChange }: {
  name: string;
  quantity: number;
  onChange: (quantity: number) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <Button
        type="button"
        variant="outline"
        className="
          size-11 scroll-mb-24
          aria-disabled:opacity-50
        "
        aria-label={`Tirar um: ${name}`}
        aria-disabled={quantity === 0}
        onClick={() => onChange(Math.max(0, quantity - 1))}
      >
        <Minus aria-hidden="true" />
      </Button>
      <span className="min-w-6 text-center tabular-nums">
        <span className="sr-only">
          Quantidade de
          {" "}
          {name}
          :
          {" "}
        </span>
        {quantity}
      </span>
      <Button
        type="button"
        className="size-11 scroll-mb-24"
        aria-label={`Adicionar um: ${name}`}
        onClick={() => onChange(Math.min(interestQuantityMax, quantity + 1))}
      >
        <Plus aria-hidden="true" />
      </Button>
    </div>
  );
}

export interface InterestDraft {
  note: string;
  reviewing: boolean;
}

export function InterestSelectionPanel({ businessId, area, items, quantities, draft, onDraftChange, whatsapp, pagePath }: {
  businessId: string;
  area?: { categoryId: string; subcategoryId: string } | undefined;
  draft: InterestDraft;
  onDraftChange: (draft: InterestDraft) => void;
  items: { id: string; name: string; price: OfferingPrice }[];
  quantities: Readonly<Record<string, number>>;
  whatsapp: string;
  pagePath: string;
}) {
  const { capture, origin } = useIdentityIntegrations();
  const { note, reviewing } = draft;
  // Focus moves only on the visitor's "Ver mensagem", not when the panel reappears after a refresh.
  const requested = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const selection = interestSelection(items, quantities, note, new URL(pagePath, origin).href);
  const open = reviewing && selection.count > 0;
  useEffect(() => {
    if (open && requested.current) {
      requested.current = false;
      heading.current?.focus();
    }
  }, [open]);
  const empty = selection.count === 0;
  useEffect(() => {
    if (empty && reviewing) onDraftChange({ note, reviewing: false });
  }, [empty, reviewing, note, onDraftChange]);
  return (
    // The message and the note are private; PostHog skips everything under this marker.
    <div className="ph-no-capture">
      {open && (
        <div className="mt-6 max-w-xl space-y-3">
          <h3
            ref={heading}
            tabIndex={-1}
            className="text-lg font-semibold"
          >
            Sua mensagem
          </h3>
          <label className="block text-sm font-medium">
            Observação (opcional)
            <textarea
              className="
                mt-1 block w-full rounded-md border border-input bg-background
                p-3 text-base
              "
              rows={2}
              maxLength={interestNoteMaxLength}
              value={note}
              onChange={event => onDraftChange({ note: event.target.value, reviewing })}
            />
          </label>
          <p className="
            rounded-lg bg-secondary p-4 text-sm/relaxed wrap-anywhere
            whitespace-pre-wrap
          "
          >
            {selection.message}
          </p>
          <p className="text-sm text-muted-foreground">Preço, disponibilidade e entrega são combinados na conversa.</p>
          <a
            href={whatsappHref(whatsapp, selection.message)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              capture("business_offering_interest_sent", { source: "business_page" });
              const contact = businessContactEvent({ source: "business_profile", businessId, kind: "whatsapp", ...area });
              capture(contact.name, contact.properties);
            }}
            className="
              flex min-h-12 items-center justify-center gap-3 rounded-lg
              bg-success px-4 font-semibold text-white
              hover:bg-success/90
              focus-visible:ring-2 focus-visible:ring-ring
              focus-visible:ring-offset-2 focus-visible:outline-none
            "
          >
            <WhatsAppIcon aria-hidden={true} className="size-6 shrink-0" />
            Enviar pelo WhatsApp
          </a>
        </div>
      )}
      {/* The live region stays mounted so the first choice is announced. */}
      <div className={empty
        ? "sr-only"
        : `
          sticky bottom-0 mt-4 flex flex-wrap items-center justify-between gap-3
          border-t bg-background py-3
        `}
      >
        <p aria-live="polite">
          {!empty && (
            <>
              {selection.count === 1 ? "1 item" : `${selection.count} itens`}
              {" · "}
              <strong className="tabular-nums">{selection.total}</strong>
            </>
          )}
        </p>
        {!empty && !open && (
          <Button
            type="button"
            className="min-h-11"
            onClick={() => {
              requested.current = true;
              onDraftChange({ note, reviewing: true });
            }}
          >
            Ver mensagem
          </Button>
        )}
      </div>
    </div>
  );
}
