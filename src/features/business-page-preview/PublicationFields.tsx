"use client";

import { useState } from "react";
import { searchBusinessTypes, type SearchableBusinessType } from "@tudomacae/advertiser-identity/businessTypeSearch";
import { Button } from "@tudomacae/react-primitives/button";
import { Input } from "@tudomacae/react-primitives/input";
import { Label } from "@tudomacae/react-primitives/label";
import type { ActivityAreaCategory } from "@tudomacae/advertiser-identity/ui";
import { businessTypeNameLength } from "@tudomacae/advertiser-identity/businessTypeRequest";
import type { PageDraftContact } from "@/features/business-claim/pageDraft";
import { PhoneField } from "./PhoneField";
import { typeWords } from "./suggestedTypes";

/** Finds a type by the word the person uses; choosing a result chooses the type. */
function TypeSearch({ types, area, choose }: { types: SearchableBusinessType[]; area: string; choose: (area: string) => void }) {
  const [query, setQuery] = useState("");
  const found = searchBusinessTypes(types, query);
  const notFound = query.trim() !== "" && found.length === 0;
  return (
    <div className="space-y-2">
      <Label htmlFor="busca-tipo">Procure pelo que você faz</Label>
      <Input
        id="busca-tipo"
        type="search"
        className="min-h-11 text-lg"
        value={query}
        onChange={event => setQuery(event.target.value)}
        // Enter here searches; it must not publish the page.
        onKeyDown={event => event.key === "Enter" && event.preventDefault()}
      />
      {/* Only this sentence is live, and it stays mounted: a screen reader can miss a region that arrives with its text. */}
      <p role="status" className={notFound ? "text-sm" : "sr-only"}>
        {found.length === 1 && "1 tipo encontrado"}
        {found.length > 1 && `${found.length} tipos encontrados`}
        {notFound && "Não achamos por essa palavra. Veja a lista completa abaixo."}
      </p>
      {found.length > 0 && (
        <div
          role="group"
          aria-label="Tipos encontrados"
          className="flex flex-wrap gap-2"
        >
          {found.map(type => (
            <Button
              key={type.id}
              type="button"
              wrap
              variant={type.id === area ? "default" : "outline"}
              aria-pressed={type.id === area}
              className="min-h-11"
              onClick={() => choose(type.id)}
            >
              {type.name}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Optional. The page is published with the type chosen above while an administrator answers. */
export function TypeRequestField({ value, change }: { value: string; change: (value: string) => void }) {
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
      <p id="tipo-pedido-ajuda" className="text-sm">Escolha acima o mais próximo. A sua página vai ao ar agora e um administrador analisa o pedido.</p>
    </div>
  );
}

interface BusinessTypeFieldProps {
  categories: ActivityAreaCategory[];
  /** Types found in what the person wrote, as `category:subcategory`. None of them starts checked. */
  suggestions: string[];
  area: string;
  refused: boolean;
  choose: (area: string) => void;
}

export function BusinessTypeField({ categories, suggestions, area, refused, choose }: BusinessTypeFieldProps) {
  const types = categories.flatMap(category => category.subcategories.map(subcategory => ({ area: `${category.id}:${subcategory.id}`, name: subcategory.name })));
  const offered = suggestions.flatMap(suggestion => types.filter(type => type.area === suggestion));
  const suggested = offered.length > 0;
  const searchable = categories.filter(category => category.isActive)
    .flatMap(category => category.subcategories.filter(subcategory => subcategory.isActive)
      .map(subcategory => ({ id: `${category.id}:${subcategory.id}`, name: subcategory.name, otherNames: typeWords(subcategory) })));
  // `tipo` is the first control of the question, where the screen puts the focus.
  const listId = suggested ? "outro-tipo" : "tipo";
  const described = suggested ? undefined : "tipo-dica";
  return (
    <div className="space-y-3">
      <h1 tabIndex={-1} className="text-3xl font-semibold tracking-tight">{suggested ? "Que tipo de negócio é o seu?" : <label htmlFor="tipo">Que tipo de negócio é o seu?</label>}</h1>
      {suggested
        ? (
            <fieldset className="min-w-0 space-y-3">
              <legend className="mb-3">Pelo que você escreveu, o cliente acharia você em:</legend>
              {offered.map((type, index) => (
                <label
                  key={type.area}
                  className="
                    flex min-h-12 items-center gap-3 rounded-md border p-3
                    text-lg wrap-anywhere
                  "
                >
                  <input
                    id={index === 0 ? "tipo" : undefined}
                    type="radio"
                    name="tipo-sugerido"
                    className="size-5 shrink-0"
                    aria-describedby={refused ? "tipo-erro" : undefined}
                    checked={area === type.area}
                    onChange={() => choose(type.area)}
                  />
                  {type.name}
                </label>
              ))}
            </fieldset>
          )
        : <p id="tipo-dica">Escolha o tipo de negócio. Se não achar o seu, escolha o mais próximo.</p>}
      <TypeSearch types={searchable} area={area} choose={choose} />
      {suggested && <label htmlFor={listId} className="block">Ou escolha outro tipo</label>}
      <select
        id={listId}
        className="min-h-12 w-full rounded-md border bg-background px-3 text-lg"
        value={suggestions.includes(area) ? "" : area}
        aria-invalid={refused || undefined}
        aria-describedby={refused ? ["tipo-erro", described].filter(Boolean).join(" ") : described}
        onChange={event => choose(event.target.value)}
      >
        <option value="">Escolha</option>
        {categories.filter(category => category.isActive).map(category => (
          <optgroup key={category.id} label={category.name}>
            {category.subcategories.filter(subcategory => subcategory.isActive && !suggestions.includes(`${category.id}:${subcategory.id}`)).map(subcategory => (
              <option key={subcategory.id} value={`${category.id}:${subcategory.id}`}>{subcategory.name}</option>
            ))}
          </optgroup>
        ))}
      </select>
      {refused && (
        <p
          id="tipo-erro"
          role="alert"
          className="text-sm text-destructive"
        >
          Escolha o tipo de negócio.
        </p>
      )}
    </div>
  );
}

export function ContactFields({ contact, refused, change }: { contact: PageDraftContact; refused: boolean; change: (contact: PageDraftContact) => void }) {
  return (
    <div className="space-y-3">
      <Label htmlFor="contato" className="text-lg">Telefone para o cliente falar com você</Label>
      <p id="contato-dica" className="text-sm text-muted-foreground">Telefone fixo também vale. O número aparece na sua página.</p>
      <PhoneField id="contato" number={contact.number} refused={refused} describedBy="contato-dica" change={number => change({ ...contact, number })} />
      <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" className="size-5" checked={contact.isWhatsapp} onChange={event => change({ ...contact, isWhatsapp: event.target.checked })} />
        Este número tem WhatsApp
      </label>
    </div>
  );
}
