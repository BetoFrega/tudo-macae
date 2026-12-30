"use client";

import { Label } from "@tudomacae/react-primitives/label";
import type { ActivityAreaCategory } from "@tudomacae/advertiser-identity/ui";
import type { PageDraftContact } from "@/features/business-claim/pageDraft";
import { PhoneField } from "./PhoneField";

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
  // `tipo` is the first control of the question, where the screen puts the focus.
  const listId = suggested ? "outro-tipo" : "tipo";
  const described = suggested ? undefined : "tipo-dica";
  return (
    <div className="space-y-3">
      <h1 tabIndex={-1} className="text-3xl font-semibold tracking-tight">{suggested ? "Que tipo de negócio é o seu?" : <label htmlFor="tipo">Que tipo de negócio é o seu?</label>}</h1>
      {suggested
        ? (
            <>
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
              <label htmlFor={listId} className="block">Ou escolha outro tipo</label>
            </>
          )
        : <p id="tipo-dica">Escolha o tipo de negócio. Se não achar o seu, escolha o mais próximo.</p>}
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
