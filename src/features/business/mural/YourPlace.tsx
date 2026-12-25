"use client";

import { businessNameMaxLength, useBusinessCreation } from "@tudomacae/advertiser-identity/discovery";
import { Button } from "@tudomacae/react-primitives/button";
import { Input } from "@tudomacae/react-primitives/input";
import { createContext, use, useId, useLayoutEffect, useRef, type FormEvent, type ReactNode, type RefObject } from "react";
import { nameNewPage } from "@/features/business-page-preview/newPageDraft";
import { CreationIntegration, type PagePreviewRelease } from "../BusinessCreationCta";

interface Draft { name: string; focused: boolean }

const DraftContext = createContext<RefObject<Draft> | null>(null);

/** Keeps the typed name and the focus when a search result moves the form to another part of the mural. */
export function YourPlaceDraft({ children }: { children: ReactNode }) {
  const draft = useRef<Draft>({ name: "", focused: false });
  return <DraftContext value={draft}>{children}</DraftContext>;
}

function YourPlaceForm() {
  const draft = use(DraftContext);
  const inputId = useId();
  const hintId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const startCreation = useBusinessCreation("home", "mural_your_place");

  // Before paint, so the next letter already reaches the new field.
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input || !draft) return;
    if (draft.current.name) input.value = draft.current.name;
    if (draft.current.focused) input.focus({ preventScroll: true });
  }, [draft]);

  const remember = (change: Partial<Draft>) => {
    if (draft) Object.assign(draft.current, change);
  };

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const name = inputRef.current?.value.trim() ?? "";
    // A name typed before the page was ready to listen is only in the field.
    remember({ name });
    startCreation(name);
  }

  return (
    <form
      // Without JavaScript the registration form still opens with the name.
      action="/minha-conta/perfis/novo"
      method="get"
      onSubmit={onSubmit}
      className="
        ph-no-capture flex h-full flex-col rounded-xl border-2 border-dashed
        border-highlight-ink/50 bg-highlight-soft p-4 wrap-anywhere
        text-highlight-foreground
      "
    >
      <input type="hidden" name="origem" value="catalogo" />
      <input type="hidden" name="entrada" value="home" />
      <h3 className="text-lg font-semibold">Aqui cabe o seu</h3>
      <label htmlFor={inputId} className="mt-1 text-sm">Nome do negócio, ou o seu</label>
      <Input
        ref={inputRef}
        id={inputId}
        name="nome"
        required
        // `required` accepts spaces; the name needs one visible character.
        pattern=".*\S.*"
        title="Escreva o nome do negócio, ou o seu."
        maxLength={businessNameMaxLength}
        autoComplete="off"
        aria-describedby={hintId}
        onChange={event => remember({ name: event.target.value })}
        onFocus={() => remember({ focused: true })}
        // React silences the blur caused by its own removal of the field.
        onBlur={() => remember({ focused: false })}
        className="ph-no-capture mt-1 min-h-11 bg-background"
      />
      <Button type="submit" className="mt-3 h-auto min-h-11 whitespace-normal">Ver minha página</Button>
      <p id={hintId} className="mt-2 text-sm">Vale também para quem trabalha sozinho ou em casa.</p>
    </form>
  );
}

export function YourPlace(release: PagePreviewRelease) {
  const draft = use(DraftContext);
  return (
    <CreationIntegration surface="home" {...release} beforePreview={() => draft && nameNewPage(draft.current.name)}>
      <YourPlaceForm />
    </CreationIntegration>
  );
}
