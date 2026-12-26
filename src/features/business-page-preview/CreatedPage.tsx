"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type Ref } from "react";
import { Button } from "@tudomacae/react-primitives/button";

interface PendingPhoto { send: () => Promise<void>; skip: () => void }

export function PublishedHeading({ ref }: { ref?: Ref<HTMLHeadingElement> }) {
  return (
    <h1
      ref={ref}
      tabIndex={-1}
      className="text-3xl font-semibold tracking-tight"
    >
      Sua página já está publicada
    </h1>
  );
}

export function EditPublishedPage({ id }: { id: string }) {
  return (
    <Button asChild wrap variant="outline" className="min-h-11">
      <Link href={`/minha-conta/perfis/${id}/editar`}>Mudar texto, contato ou foto</Link>
    </Button>
  );
}

/** The page exists; `photo` is what did not reach it yet. */
export function CreatedPage({ id, notice, photo }: { id: string; notice?: string | undefined; photo?: PendingPhoto }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [sending, setSending] = useState(false);
  useEffect(() => heading.current?.focus(), []);
  async function send({ send: sendPhoto }: PendingPhoto) {
    setSending(true);
    await sendPhoto();
    setSending(false);
  }
  return (
    <div className="space-y-4">
      <PublishedHeading ref={heading} />
      {notice && <p role="alert" className="wrap-anywhere">{notice}</p>}
      <div className="flex flex-wrap gap-3">
        {photo && (
          <>
            <Button type="button" wrap className="min-h-11" disabled={sending} onClick={() => void send(photo)}>{sending ? "Enviando a foto…" : "Enviar a foto"}</Button>
            <Button type="button" wrap variant="outline" className="min-h-11" disabled={sending} onClick={photo.skip}>Deixar sem foto</Button>
          </>
        )}
        <EditPublishedPage id={id} />
      </div>
    </div>
  );
}
