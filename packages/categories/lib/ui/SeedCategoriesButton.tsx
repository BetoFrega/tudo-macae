"use client";

import { useState } from "react";
import { Button } from "@tudomacae/react-primitives/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@tudomacae/react-primitives/dialog";
import { useCategoryUI } from "./context";

/** Seeding overwrites what administrators changed in the initial categories, so it waits for a confirmation. */
export function SeedCategoriesButton() {
  const { seedCategories } = useCategoryUI();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<"idle" | "seeding" | "done" | "failed">("idle");
  const handleSeed = async () => {
    setState("seeding");
    try {
      await seedCategories();
      setState("done");
    }
    catch (error) {
      console.error("Error seeding categories:", error);
      setState("failed");
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (state === "seeding") return;
        setOpen(value);
        setState("idle");
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" wrap>Recriar categorias iniciais</Button>
      </DialogTrigger>
      <DialogContent
        className="max-h-[85vh] overflow-y-auto wrap-anywhere"
        onOpenAutoFocus={(event) => {
          // With enlarged text the first button is below the visible part, so focus starts on the dialog.
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
        onKeyDown={(event) => {
          // Radix wraps Shift+Tab only from the first control, and focus starts on the dialog, before it.
          if (event.key !== "Tab" || !event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
          if (event.target !== event.currentTarget) return;
          event.preventDefault();
          [...event.currentTarget.querySelectorAll<HTMLElement>("button:enabled")].at(-1)?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Recriar as categorias iniciais?</DialogTitle>
          <DialogDescription>
            As categorias e subcategorias com o slug de uma inicial voltam ao nome, à ordem e à situação originais, mesmo as que você criou. O que você mudou nelas se perde. As iniciais que foram excluídas ou tiveram o slug trocado são criadas de novo. As outras não mudam.
          </DialogDescription>
        </DialogHeader>
        {state === "failed" && (
          <p
            role="alert"
            className="text-sm text-destructive"
          >
            Não foi possível recriar todas as categorias. Tente novamente.
          </p>
        )}
        {state === "done" && <p role="status" className="text-sm font-medium">As categorias iniciais foram recriadas.</p>}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline" wrap disabled={state === "seeding"}>{state === "done" ? "Fechar" : "Cancelar"}</Button>
          </DialogClose>
          {state !== "done" && (
            <Button variant="destructive" wrap disabled={state === "seeding"} onClick={handleSeed}>
              {state === "seeding" ? "Recriando…" : "Recriar categorias"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
