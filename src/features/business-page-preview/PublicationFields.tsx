"use client";

import { Label } from "@tudomacae/react-primitives/label";
import type { ActivityAreaCategory } from "@tudomacae/advertiser-identity/ui";
import type { PageDraftContact } from "@/features/business-claim/pageDraft";
import { PhoneField } from "./PhoneField";

export function BusinessTypeField({ categories, area, refused, choose }: { categories: ActivityAreaCategory[]; area: string; refused: boolean; choose: (area: string) => void }) {
  return (
    <div className="space-y-3">
      <h1 className="text-3xl font-semibold tracking-tight"><label htmlFor="tipo">Que tipo de negócio é o seu?</label></h1>
      <p id="tipo-dica">Escolha o tipo de negócio. Se não achar o seu, escolha o mais próximo.</p>
      <select
        id="tipo"
        className="min-h-12 w-full rounded-md border bg-background px-3 text-lg"
        value={area}
        aria-invalid={refused || undefined}
        aria-describedby={refused ? "tipo-erro tipo-dica" : "tipo-dica"}
        onChange={event => choose(event.target.value)}
      >
        <option value="">Escolha</option>
        {categories.filter(category => category.isActive).map(category => (
          <optgroup key={category.id} label={category.name}>
            {category.subcategories.filter(subcategory => subcategory.isActive).map(subcategory => (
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
