"use client";

import { useState } from "react";
import { changeOffersConsent } from "./actions";

/**
 * One switch grants and revokes; the stored answer changes only when the Worker confirms it.
 * With the points store off, `canGrant` is false: the switch still revokes but cannot grant again.
 */
export function OffersConsentSwitch({ granted: initial, canGrant = true }: { granted: boolean; canGrant?: boolean }) {
  const [granted, setGranted] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const locked = saving || (!granted && !canGrant);

  async function toggle() {
    setSaving(true);
    setMessage(null);
    // A lost transport answer reads as an error, so the switch stays usable for another try.
    const result = await changeOffersConsent(!granted, "preferences").catch(() => ({ status: "error" as const }));
    setSaving(false);
    if (result.status === "error") {
      setMessage({ text: "Não deu para salvar agora. Tente de novo.", error: true });
      return;
    }
    setGranted(result.granted);
    setMessage({ text: result.granted ? "Pronto: você vai receber ofertas e promoções por e-mail." : "Pronto: você não vai mais receber ofertas e promoções.", error: false });
  }

  return (
    <div className="space-y-3">
      <div className="
        flex flex-wrap items-center justify-between gap-4 rounded-lg border p-4
      "
      >
        {/* The 12rem basis grows with enlarged text, so the switch moves below the text instead of past the edge. */}
        <div className="min-w-0 flex-[1_1_12rem]">
          <p id="offers-consent-label" className="font-medium">Receber ofertas e promoções por e-mail</p>
          <p
            id="offers-consent-hint"
            className="mt-1 text-sm text-muted-foreground"
          >
            Negócios que você favoritou podem avisar quando publicarem um anúncio novo. No máximo 1 e-mail por semana de cada negócio.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={granted}
          aria-labelledby="offers-consent-label"
          aria-describedby="offers-consent-hint"
          // Not `disabled`: that would drop the keyboard focus while saving.
          aria-disabled={locked}
          aria-busy={saving}
          onClick={() => {
            if (!locked) void toggle();
          }}
          className={`
            relative inline-flex h-11 w-18 shrink-0 items-center rounded-full
            border-2 border-transparent transition-colors
            focus-visible:outline-2 focus-visible:outline-offset-2
            focus-visible:outline-ring
            aria-disabled:opacity-60
            ${granted ? "bg-primary" : "bg-muted-foreground"}
          `}
        >
          <span
            aria-hidden="true"
            className={`
              inline-block size-9 rounded-full bg-background shadow-sm
              transition-transform
              motion-reduce:transition-none
              ${granted ? "translate-x-7" : "translate-x-0"}
            `}
          />
        </button>
      </div>
      <p
        role="status"
        aria-live="polite"
        className={`
          text-sm
          empty:hidden
          ${message?.error ? "text-destructive" : ""}
        `}
      >
        {message?.text}
      </p>
    </div>
  );
}
