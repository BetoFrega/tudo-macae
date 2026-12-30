"use client";
import { useState } from "react";
import { Input } from "@tudomacae/react-primitives/input";
import { Label } from "@tudomacae/react-primitives/label";
import { businessTypeNameLength } from "../../businessTypeRequest";

/** Optional. The page stays with the type chosen on the form while an administrator answers. */
export function TypeRequestField({ value, change, hint }: { value: string; change: (value: string) => void; hint: string }) {
  return (
    <div className="space-y-2">
      <Label htmlFor="tipo-pedido">Não achou o seu tipo? Diga qual é (opcional)</Label>
      <Input
        id="tipo-pedido"
        className="min-h-11 text-lg"
        maxLength={businessTypeNameLength.max}
        aria-describedby="tipo-pedido-ajuda"
        value={value}
        onChange={event => change(event.target.value)}
      />
      <p id="tipo-pedido-ajuda" className="text-sm">{hint}</p>
    </div>
  );
}

/** Keeps the request for a missing type. `false` means it was not kept. */
export type RequestBusinessType = (businessId: string, text: string) => Promise<boolean>;

/** The request typed on the profile form of a Business, sent once the page is saved. */
export function useTypeRequest(request: RequestBusinessType | undefined, pageKinds: (string | null)[], profileId: string | undefined) {
  const [text, setText] = useState("");
  const [unsentFor, setUnsentFor] = useState<string>();
  const shown = Boolean(request) && pageKinds.includes("business");
  return {
    field: shown && <TypeRequestField value={text} change={setText} hint="Escolha acima o mais próximo. Um administrador analisa o pedido." />,
    /** The page a save edits. One created with its request still to send is edited, whatever changed on the form. */
    pageId: profileId ?? unsentFor,
    createdUnsent: Boolean(unsentFor) && !profileId,
    /** `true` when there was nothing to send or the request was kept. */
    async send(businessId: string) {
      if (!shown || !text.trim()) return true;
      if (!await request!(businessId, text.trim()).catch(() => false)) {
        setUnsentFor(businessId);
        return false;
      }
      setText("");
      return true;
    },
  };
}
