"use client";

import { Label } from "@tudomacae/react-primitives/label";
import type { ActivityAreaCategory } from "@tudomacae/advertiser-identity/ui";
import type { PageDraftContact } from "@/features/business-claim/pageDraft";
import { PhoneField } from "./PhoneField";

interface BusinessTypeFieldProps {
  categories: ActivityAreaCategory[];
  area: string;
  /** The type found in what the person wrote, as `category:subcategory`. */
  suggested: string | null;
  refused: boolean;
  choose: (area: string) => void;
}

function typeName(categories: ActivityAreaCategory[], area: string | null) {
  return categories.flatMap(category => category.subcategories.map(subcategory => ({ id: `${category.id}:${subcategory.id}`, name: subcategory.name })))
    .find(type => type.id === area)?.name;
}

export function BusinessTypeField({ categories, area, suggested, refused, choose }: BusinessTypeFieldProps) {
  const suggestion = typeName(categories, suggested);
  return (
    <div className="space-y-3">
      <h1 className="text-3xl font-semibold tracking-tight">{suggestion ? "Que tipo de negócio é o seu?" : <label htmlFor="tipo">Que tipo de negócio é o seu?</label>}</h1>
      {/* Mounted before the suggestion arrives, so that its arrival is announced. */}
      <p role="status" className="sr-only">{suggestion && `Sugerimos o tipo ${suggestion}.`}</p>
      {suggestion
        ? (
            <>
              <p id="tipo-dica">Pelo que você escreveu, o cliente acharia você em:</p>
              <label className="
                flex min-h-12 items-center gap-3 rounded-md border p-3 text-lg
                wrap-anywhere
              "
              >
                <input type="radio" className="size-5 shrink-0" aria-describedby="tipo-dica" checked={area === suggested} onChange={() => choose(suggested!)} />
                {suggestion}
              </label>
              <label htmlFor="tipo" className="block">Ou escolha outro tipo</label>
            </>
          )
        : <p id="tipo-dica">Escolha o tipo de negócio. Se não achar o seu, escolha o mais próximo.</p>}
      <select
        id="tipo"
        className="min-h-12 w-full rounded-md border bg-background px-3 text-lg"
        value={suggestion && area === suggested ? "" : area}
        aria-invalid={refused || undefined}
        aria-describedby={refused ? "tipo-erro tipo-dica" : "tipo-dica"}
        onChange={event => choose(event.target.value)}
      >
        <option value="">Escolha</option>
        {categories.filter(category => category.isActive).map(category => (
          <optgroup key={category.id} label={category.name}>
            {category.subcategories.filter(subcategory => subcategory.isActive && `${category.id}:${subcategory.id}` !== suggested).map(subcategory => (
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
