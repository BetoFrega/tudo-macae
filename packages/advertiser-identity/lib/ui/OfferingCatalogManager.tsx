"use client";
import { useIdentityIntegrations, useOfferingCommands } from "./context";
import { useEffect, useLayoutEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { ChevronRight } from "lucide-react";
import { Button } from "@tudomacae/react-primitives/button";
import { offeringPriceLabel } from "../../offeringPresentation";
import type { OfferingCatalogState, OfferingFieldErrors } from "../../offeringCatalog";
import { ItemFields } from "./OfferingItemFields";
function savedMessage(form: FormData, withdrawn: boolean) {
  const operation = form.get("operation");
  if (operation === "enablement")
    return withdrawn ? "Catálogo retirado da página. Cadastro preservado." : "Catálogo de volta à página.";
  if (operation === "visibility")
    return form.get("visible") === "true" ? "Item marcado para exibição." : "Item ocultado. Cadastro preservado.";
  return "Item salvo.";
}
function ItemRow({ item, admin, errors, onSubmit }: {
  item: OfferingCatalogState["items"][number];
  admin: boolean;
  errors: OfferingFieldErrors;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <article className="min-w-0 border-t py-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <h3 className="text-lg font-semibold wrap-anywhere">{item.name}</h3>
          <p className="text-sm font-medium tabular-nums">{offeringPriceLabel(item.price)}</p>
          <p className="text-sm">{item.visible ? "Marcado para exibição" : "Item oculto"}</p>
        </div>
        <form onSubmit={onSubmit}>
          <input type="hidden" name="operation" value="visibility" />
          <input type="hidden" name="itemId" value={item.id} />
          <input type="hidden" name="visible" value={String(!item.visible)} />
          <Button
            className="
              min-h-11
              focus-visible:ring-primary
            "
            variant="outline"
          >
            {item.visible ? "Ocultar item" : "Exibir item"}
          </Button>
        </form>
      </div>
      <details className="group mt-3">
        <summary className="
          flex min-h-11 cursor-pointer items-center gap-2 rounded-md text-sm
          font-medium text-primary underline-offset-4
          hover:underline
          focus-visible:outline-2 focus-visible:outline-offset-2
          focus-visible:outline-primary
        "
        >
          <ChevronRight
            aria-hidden="true"
            className="
              size-4 transition-transform
              group-open:rotate-90
              motion-reduce:transition-none
            "
          />
          Editar item
          <span className="sr-only">
            :
            {item.name}
          </span>
        </summary>
        <form onSubmit={onSubmit} className="mt-4 grid gap-3">
          <ItemFields item={item} admin={admin} errors={errors} />
          <Button
            type="submit"
            className="
              mt-2 min-h-11
              focus-visible:ring-primary
            "
          >
            Salvar item
          </Button>
        </form>
      </details>
    </article>
  );
}
/**
 * Closes a saved edit and names what takes focus back once the fieldset is enabled again.
 * Without an answer, the status does: a saved new item remounts its form, button included.
 */
function focusAfterSave(form: FormData, submitted: HTMLFormElement, saved: boolean) {
  const button = submitted.querySelector<HTMLElement>("button:not([type=button])");
  if (!saved || form.get("operation") !== "save") return button;
  if (!form.get("itemId")) return null;
  const editor = submitted.closest("details");
  editor?.removeAttribute("open");
  return editor?.querySelector("summary") ?? null;
}
function Enablement({ withdrawn, admin, pending, onSubmit }: {
  withdrawn: boolean;
  admin: boolean;
  pending: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <div className="
      flex flex-col gap-4 rounded-xl bg-secondary p-5
      sm:flex-row sm:items-center sm:justify-between
    "
    >
      <p className="max-w-xl font-medium">{withdrawn ? "Um administrador retirou este catálogo da página. Os itens continuam salvos." : "Catálogo visível na página do negócio."}</p>
      {admin && (
        <form onSubmit={onSubmit} className="shrink-0">
          <input type="hidden" name="operation" value="enablement" />
          <input type="hidden" name="enabled" value={String(withdrawn)} />
          <Button
            className="
              min-h-11 w-full whitespace-normal
              focus-visible:ring-primary
              sm:w-auto
            "
            disabled={pending}
            variant="outline"
          >
            {withdrawn ? "Voltar a exibir o catálogo" : "Retirar catálogo da página"}
          </Button>
        </form>
      )}
    </div>
  );
}
export function OfferingCatalogManager({ businessId, initial, admin }: {
  businessId: string;
  initial: OfferingCatalogState;
  admin: boolean;
}) {
  const { capture } = useIdentityIntegrations();
  const { changeOfferingCatalog } = useOfferingCommands();
  const [state, setState] = useState(initial);
  const [message, setMessage] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{ itemId: string; fields: OfferingFieldErrors } | null>(null);
  const [pending, startTransition] = useTransition();
  const tracked = useRef(false);
  const status = useRef<HTMLParagraphElement>(null);
  const focusNext = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (focusNext.current && !pending) {
      focusNext.current.focus();
      focusNext.current = null;
    }
  }, [state, message, pending]);
  useEffect(() => {
    if (!tracked.current) {
      tracked.current = true;
      capture("business_offering_management_entered", { source: admin ? "administration" : "account" });
    }
  }, [admin, capture]);
  // A form `action` resets the fields after every attempt, erasing what a failed save must keep.
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitted = event.currentTarget;
    const form = new FormData(submitted);
    setMessage("Salvando alterações…");
    setFieldErrors(null);
    startTransition(async () => {
      const result = await changeOfferingCatalog(businessId, state.revision, form)
        .catch(() => ({ error: "Não foi possível salvar. Confira sua conexão e tente novamente." }));
      // The disabled fieldset drops focus during the save.
      focusNext.current = focusAfterSave(form, submitted, "state" in result) ?? status.current;
      if ("state" in result) {
        if (state.items.length === 0 && result.state.items.length > 0)
          capture("business_offering_first_item_saved", { source: admin ? "administration" : "account" });
        setState(result.state);
        setMessage(savedMessage(form, result.state.withdrawn));
      }
      else {
        setMessage(result.error ?? "Não foi possível salvar.");
        if ("fieldErrors" in result) setFieldErrors({ itemId: String(form.get("itemId") ?? "new"), fields: result.fieldErrors });
      }
    });
  }
  return (
    <section
      className={
        // PostHog's privacy marker is a provider contract, not a Tailwind utility.

        "ph-no-capture mx-auto max-w-5xl space-y-8"
      }
      data-private-offering-catalog="true"
      aria-labelledby="catalog-management-title"
    >
      <header className="space-y-3">
        <h1
          id="catalog-management-title"
          className="text-3xl font-bold tracking-tight"
        >
          Catálogo do negócio
        </h1>
        <p className="max-w-2xl text-base/relaxed">Cada item adicionado aparece na página do negócio, onde o cliente escolhe o que quer. Com um telefone de WhatsApp no cadastro, ele envia a lista para você. Você pode ocultar um item quando quiser.</p>
      </header>
      {(admin || state.withdrawn) && <Enablement withdrawn={state.withdrawn} admin={admin} pending={pending} onSubmit={submit} />}
      <fieldset
        disabled={pending}
        // The margin keeps a focused control clear of the status stuck to the bottom of the screen.
        className="
          grid min-w-0 gap-10
          **:scroll-mb-28
          lg:grid-cols-2
        "
      >
        <legend className="sr-only">Itens do catálogo</legend>
        <div className="min-w-0">
          <h2 className="mb-4 text-xl font-semibold">Itens do catálogo</h2>
          {state.items.length > 0 && state.items.length < 100 && (
            <Button
              type="button"
              variant="outline"
              className="
                mb-4 min-h-11 w-full
                lg:hidden
              "
              onClick={() => document.getElementById("new-name")?.focus()}
            >
              Ir para novo item
            </Button>
          )}
          {state.items.length === 0 && (
            <p className="rounded-xl border border-dashed p-6 text-sm/relaxed">
              Nenhum item cadastrado.
            </p>
          )}
          {state.items.map(item => (
            <ItemRow
              key={item.id}
              item={item}
              admin={admin}
              errors={fieldErrors?.itemId === item.id ? fieldErrors.fields : {}}
              onSubmit={submit}
            />
          ))}
        </div>
        {state.items.length < 100 && (
          <form
            key={state.items.length}
            onSubmit={submit}
            className="
              grid min-w-0 content-start gap-3 border-t pt-6
              lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8
            "
          >
            <h2 className="mb-2 text-xl font-semibold">Novo item</h2>
            <ItemFields admin={admin} errors={fieldErrors?.itemId === "new" ? fieldErrors.fields : {}} />
            <Button
              type="submit"
              className="
                mt-3 min-h-11
                focus-visible:ring-primary
              "
            >
              Adicionar item
            </Button>
          </form>
        )}
      </fieldset>
      {/* Last in the section, so `sticky` keeps it on screen wherever the owner acted. */}
      <p
        ref={status}
        role="status"
        aria-live="polite"
        tabIndex={-1}
        className="
          sticky bottom-3 z-10 rounded-xl border bg-background p-4 font-medium
          shadow-lg
          empty:hidden
          focus-visible:outline-2 focus-visible:outline-offset-2
          focus-visible:outline-primary
        "
      >
        {message}
      </p>
    </section>
  );
}
