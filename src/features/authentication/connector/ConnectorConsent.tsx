"use client";

import { useState } from "react";
import { Button } from "@tudomacae/react-primitives/button";
import { z } from "zod";

const redirect = z.object({ url: z.string() });

/** Sends the signed query back with the person's answer; the server returns where the browser goes next. */
export function ConnectorConsent({ oauthQuery }: { oauthQuery: string }) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  async function answer(accept: boolean) {
    setPending(true);
    setFailed(false);
    const response = await fetch("/api/auth/oauth2/consent", {
      method: "POST",
      headers: { "content-type": "application/json", "accept": "application/json" },
      body: JSON.stringify({ accept, oauth_query: oauthQuery }),
    }).catch(() => undefined);
    const next = response?.ok ? redirect.safeParse(await response.json()) : undefined;
    if (next?.success) {
      window.location.assign(next.data.url);
      return;
    }
    setPending(false);
    setFailed(true);
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-3">
        <Button disabled={pending} onClick={() => answer(true)}>Permitir</Button>
        <Button disabled={pending} variant="outline" onClick={() => answer(false)}>Recusar</Button>
      </div>
      {failed && (
        <p role="alert" className="text-sm text-destructive">
          Não foi possível registrar sua resposta. Volte ao Claude e conecte de novo.
        </p>
      )}
    </div>
  );
}
