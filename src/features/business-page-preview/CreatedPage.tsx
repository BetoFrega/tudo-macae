"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type Ref, type RefObject } from "react";
import { Button } from "@tudomacae/react-primitives/button";

interface PendingPhoto { send: () => Promise<void>; skip: () => void }

export function PublishedHeading({ ref }: { ref: Ref<HTMLHeadingElement> }) {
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

/** Actions that another tab can take away at any time. A focus that was on them, or on a dialog they opened, goes to the heading; any other stays. */
export function PhotoActions({ heading, children }: { heading: RefObject<HTMLHeadingElement | null>; children: ReactNode }) {
  const actions = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = actions.current;
    const focusHeading = () => heading.current?.focus();
    return () => {
      const holdsFocus = element?.contains(document.activeElement) || element?.querySelector("[aria-haspopup=dialog][data-state=open]");
      // An open dialog keeps the focus inside it until it leaves the page.
      if (holdsFocus) queueMicrotask(focusHeading);
    };
  }, [heading]);
  return <div ref={actions} className="flex flex-wrap gap-3">{children}</div>;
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
          <PhotoActions heading={heading}>
            <Button type="button" wrap className="min-h-11" disabled={sending} onClick={() => void send(photo)}>{sending ? "Enviando a foto…" : "Enviar a foto"}</Button>
            <Button type="button" wrap variant="outline" className="min-h-11" disabled={sending} onClick={photo.skip}>Deixar sem foto</Button>
          </PhotoActions>
        )}
        <EditPublishedPage id={id} />
      </div>
    </div>
  );
}
