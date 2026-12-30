"use client";

import { useState } from "react";
import { searchBusinessTypes, suggestBusinessTypes, type SearchableBusinessType } from "@tudomacae/advertiser-identity/businessTypeSearch";
import { Button } from "@tudomacae/react-primitives/button";
import { Input } from "@tudomacae/react-primitives/input";
import { Label } from "@tudomacae/react-primitives/label";
import type { ActivityAreaCategory } from "@tudomacae/advertiser-identity/ui";
import type { PageDraftContact } from "@/features/business-claim/pageDraft";
import { PhoneField } from "./PhoneField";

/** Shortcuts to types of the list below; the chosen one is pressed, and none is chosen for the person. */
function TypeShortcuts({ label, types, area, choose }: { label: string; types: SearchableBusinessType[]; area: string; choose: (area: string) => void }) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex flex-wrap items-center gap-2"
    >
      <p aria-hidden className="w-full text-sm text-muted-foreground">{label}</p>
      {types.map(type => (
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
  );
}

interface BusinessTypeFieldProps {
  categories: ActivityAreaCategory[];
  /** What the person wrote about what they sell or do; suggestions come from it, on this device. */
  description: string;
  area: string;
  refused: boolean;
  choose: (area: string) => void;
}

export function BusinessTypeField({ categories, description, area, refused, choose }: BusinessTypeFieldProps) {
  const [query, setQuery] = useState("");
  const offered = categories.filter(category => category.isActive)
    .map(category => ({ ...category, subcategories: category.subcategories.filter(subcategory => subcategory.isActive) }));
  const types = offered.flatMap(category => category.subcategories.map(subcategory => ({ ...subcategory, id: `${category.id}:${subcategory.id}` })));
  const suggested = suggestBusinessTypes(types, description);
  const found = searchBusinessTypes(types, query);
  return (
    <div className="space-y-3">
      <h1 className="text-3xl font-semibold tracking-tight"><label htmlFor="tipo">Que tipo de negócio é o seu?</label></h1>
      <p id="tipo-dica">Escolha o tipo de negócio. Se não achar o seu, escolha o mais próximo.</p>
      {suggested.length > 0 && <TypeShortcuts label="Sugestões pelo que você escreveu" types={suggested} area={area} choose={choose} />}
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
        <div aria-live="polite">
          {found.length > 0 && <TypeShortcuts label="Tipos encontrados" types={found} area={area} choose={choose} />}
          {query.trim() !== "" && found.length === 0 && <p className="text-sm">Não achamos por essa palavra. Veja a lista completa abaixo.</p>}
        </div>
      </div>
      <select
        id="tipo"
        className="min-h-12 w-full rounded-md border bg-background px-3 text-lg"
        value={area}
        aria-invalid={refused || undefined}
        aria-describedby={refused ? "tipo-erro tipo-dica" : "tipo-dica"}
        onChange={event => choose(event.target.value)}
      >
        <option value="">Escolha</option>
        {offered.map(category => (
          <optgroup key={category.id} label={category.name}>
            {category.subcategories.map(subcategory => (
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
