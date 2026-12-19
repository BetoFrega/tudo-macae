"use client";

import { RotateCcw, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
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
import { restoreAdvertiserProfile, trashAdvertiserProfile } from "../actions/trashAdvertiserProfile";

export function TrashProfileButton({ profileId, title }: { profileId: string; title: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function trash() {
    setPending(true);
    setError("");
    try {
      const result = await trashAdvertiserProfile(profileId);
      if (!result.success) {
        setError(result.error);
        return;
      }
      setOpen(false);
      router.refresh();
    }
    catch {
      setError("Não foi possível apagar o perfil. Tente novamente.");
    }
    finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(value) => { if (!pending) setOpen(value); }}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          className="
            h-auto min-h-11 w-full gap-2 py-2 whitespace-normal text-destructive
            hover:text-destructive
          "
          aria-label={`Apagar perfil: ${title}`}
          onClick={() => setError("")}
        >
          <Trash2 aria-hidden="true" className="size-4" />
          Apagar perfil
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            Apagar “
            {title}
            ”?
          </DialogTitle>
          <DialogDescription>
            O perfil e todos os anúncios dele saem do site agora. Eles ficam na lixeira por 30 dias, e você pode
            restaurar tudo nesse prazo. Depois disso, o perfil, os anúncios e o catálogo são apagados de vez.
          </DialogDescription>
        </DialogHeader>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline" disabled={pending}>Cancelar</Button>
          </DialogClose>
          <Button type="button" variant="destructive" onClick={trash} disabled={pending}>
            {pending ? "Apagando…" : "Apagar perfil"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RestoreProfileButton({ profileId, title }: { profileId: string; title: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function restore() {
    setPending(true);
    setError("");
    try {
      const result = await restoreAdvertiserProfile(profileId);
      if (!result.success) {
        setError(result.error);
        return;
      }
      router.refresh();
    }
    catch {
      setError("Não foi possível restaurar o perfil. Tente novamente.");
    }
    finally {
      setPending(false);
    }
  }

  return (
    <div className="flex w-full flex-col gap-2">
      <Button
        type="button"
        variant="outline"
        className="h-auto min-h-11 w-full gap-2 py-2 whitespace-normal"
        aria-label={`Restaurar perfil: ${title}`}
        onClick={restore}
        disabled={pending}
      >
        <RotateCcw aria-hidden="true" className="size-4" />
        {pending ? "Restaurando…" : "Restaurar perfil"}
      </Button>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
