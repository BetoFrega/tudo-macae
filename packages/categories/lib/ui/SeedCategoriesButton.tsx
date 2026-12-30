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

interface SeedCopy {
  trigger: string;
  title: string;
  description: string;
  confirm: string;
  pending: string;
  failed: string;
  done: string;
  destructive: boolean;
}

const restoreCopy: SeedCopy = {
  trigger: "Recriar categorias iniciais",
  title: "Recriar as categorias iniciais?",
  description: "As categorias e subcategorias com o slug de uma inicial voltam ao nome, à ordem, à situação e aos outros nomes originais, mesmo as que você criou. O que você mudou nelas se perde. As iniciais que foram excluídas ou tiveram o slug trocado são criadas de novo. As outras não mudam.",
  confirm: "Recriar categorias",
  pending: "Recriando…",
  failed: "Não foi possível recriar todas as categorias. Tente novamente.",
  done: "As categorias iniciais foram recriadas.",
  destructive: true,
};

const completionCopy: SeedCopy = {
  trigger: "Acrescentar o que falta",
  title: "Acrescentar o que falta das categorias iniciais?",
  description: "Cria as categorias e subcategorias iniciais que não existem, inclusive as que você excluiu, e acrescenta os outros nomes que faltam. Nome, ordem e situação do que já existe não mudam. O que for criado aparece para o público na hora.",
  confirm: "Acrescentar",
  pending: "Acrescentando…",
  failed: "Não foi possível acrescentar tudo. Tente novamente.",
  done: "Pronto. O que faltava foi acrescentado.",
  destructive: false,
};

/** Seeding overwrites what administrators changed in the initial categories, so it waits for a confirmation. */
export function SeedCategoriesButton() {
  const { seedCategories } = useCategoryUI();
  return <ConfirmedSeed copy={restoreCopy} run={seedCategories} />;
}

/** Publishes the missing initial categories, so it also waits for a confirmation. */
export function CompleteCategoriesButton() {
  const { completeCategories } = useCategoryUI();
  return <ConfirmedSeed copy={completionCopy} run={completeCategories} />;
}

function ConfirmedSeed({ copy, run }: { copy: SeedCopy; run: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<"idle" | "seeding" | "done" | "failed">("idle");
  const handleSeed = async () => {
    setState("seeding");
    try {
      await run();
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
        <Button variant="outline" wrap>{copy.trigger}</Button>
      </DialogTrigger>
      <DialogContent
        className="max-h-[85vh] overflow-y-auto wrap-anywhere"
        startAtTop
      >
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.description}</DialogDescription>
        </DialogHeader>
        {state === "failed" && (
          <p
            role="alert"
            className="text-sm text-destructive"
          >
            {copy.failed}
          </p>
        )}
        {state === "done" && <p role="status" className="text-sm font-medium">{copy.done}</p>}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline" wrap disabled={state === "seeding"}>{state === "done" ? "Fechar" : "Cancelar"}</Button>
          </DialogClose>
          {state !== "done" && (
            <Button variant={copy.destructive ? "destructive" : "default"} wrap disabled={state === "seeding"} onClick={handleSeed}>
              {state === "seeding" ? copy.pending : copy.confirm}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
