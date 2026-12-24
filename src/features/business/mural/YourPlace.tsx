"use client";

import { businessNameMaxLength, useBusinessCreation } from "@tudomacae/advertiser-identity/discovery";
import { Button } from "@tudomacae/react-primitives/button";
import { Input } from "@tudomacae/react-primitives/input";
import { useId, useRef, type FormEvent } from "react";
import { CreationIntegration } from "../BusinessCreationCta";

function YourPlaceForm() {
  const inputId = useId();
  const hintId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const startCreation = useBusinessCreation("home", "mural_your_place");

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    startCreation(inputRef.current?.value.trim());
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
        className="ph-no-capture mt-1 min-h-11 bg-background"
      />
      <Button type="submit" className="mt-3 h-auto min-h-11 whitespace-normal">Ver minha página</Button>
      <p id={hintId} className="mt-2 text-sm">Vale também para quem trabalha sozinho ou em casa.</p>
    </form>
  );
}

export function YourPlace() {
  return <CreationIntegration><YourPlaceForm /></CreationIntegration>;
}
