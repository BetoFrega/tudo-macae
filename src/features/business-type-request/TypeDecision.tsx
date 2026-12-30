"use client";

import { useActionState, useId } from "react";
import { businessTypeNameLength } from "@tudomacae/advertiser-identity/businessTypeRequest";
import { Button } from "@tudomacae/react-primitives/button";
import { Input } from "@tudomacae/react-primitives/input";
import { Label } from "@tudomacae/react-primitives/label";
import { decideBusinessTypeRequest } from "./actions";

interface Category { id: string; name: string; subcategories: { id: string; name: string }[] }

const selectClass = "min-h-11 w-full rounded-md border bg-background px-3";

/** The two answers that move the page: a new type, or one that exists. */
export function TypeDecision({ businessId, requestedAt, businessName, requested, categories }: { businessId: string; requestedAt: number; businessName: string; requested: string; categories: Category[] }) {
  const [state, decide, deciding] = useActionState(decideBusinessTypeRequest.bind(null, businessId, requestedAt), {});
  const id = useId();
  return (
    <div className="space-y-2">
      <details>
        <summary className="min-h-11 content-center font-medium">Criar o tipo</summary>
        <form action={decide} className="space-y-2" aria-label={`Criar o tipo pedido por ${businessName}`}>
          <input type="hidden" name="kind" value="create" />
          <Label htmlFor={`${id}-nome`}>Nome do tipo</Label>
          <Input
            id={`${id}-nome`}
            name="name"
            defaultValue={requested}
            required
            maxLength={businessTypeNameLength.max}
            className="min-h-11 bg-background"
          />
          <Label htmlFor={`${id}-categoria`}>Categoria</Label>
          <select id={`${id}-categoria`} name="categoryId" required defaultValue="" className={selectClass}>
            <option value="" disabled>Escolha</option>
            {categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
          </select>
          <Button type="submit" wrap className="min-h-11" disabled={deciding}>Criar e mudar a página</Button>
        </form>
      </details>
      <details>
        <summary className="min-h-11 content-center font-medium">Usar um tipo que existe</summary>
        <form action={decide} className="space-y-2" aria-label={`Usar um tipo que existe para ${businessName}`}>
          <input type="hidden" name="kind" value="existing" />
          <Label htmlFor={`${id}-tipo`}>Tipo</Label>
          <select id={`${id}-tipo`} name="area" required defaultValue="" className={selectClass}>
            <option value="" disabled>Escolha</option>
            {categories.map(category => (
              <optgroup key={category.id} label={category.name}>
                {category.subcategories.map(subcategory => <option key={subcategory.id} value={`${category.id}:${subcategory.id}`}>{subcategory.name}</option>)}
              </optgroup>
            ))}
          </select>
          <label className="flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              name="keepName"
              defaultChecked
              className="size-5"
            />
            {`Guardar “${requested}” como outro nome desse tipo`}
          </label>
          <p className="text-sm text-muted-foreground">Desmarque se o tipo escolhido é mais amplo que o pedido.</p>
          <Button type="submit" wrap className="min-h-11" disabled={deciding}>Mudar a página para este tipo</Button>
        </form>
      </details>
      {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
    </div>
  );
}
