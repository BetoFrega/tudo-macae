"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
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
import { Label } from "@tudomacae/react-primitives/label";
import { Textarea } from "@tudomacae/react-primitives/textarea";
import { deleteAd } from "../actions/deleteAd";

interface DeleteAdButtonProps {
  adId: string;
  onDialogOpenChange?: (open: boolean) => void;
}

export function DeleteAdButton({ adId, onDialogOpenChange }: DeleteAdButtonProps) {
  const router = useRouter();
  const [isDeleting, setIsDeleting] = useState(false);
  const [open, setOpen] = useState(false);
  const [refusal, setRefusal] = useState<{ reasonRequired: boolean; error: string }>();
  const [reason, setReason] = useState("");
  const reasonId = useId();

  const handleOpenChange = (value: boolean) => {
    setOpen(value);
    setRefusal(undefined);
    setReason("");
    onDialogOpenChange?.(value);
  };

  const handleDelete = async () => {
    setIsDeleting(true);
    try {
      const result = await deleteAd(adId, reason);
      if (!result.success) {
        setRefusal(result);
        return;
      }
      handleOpenChange(false);
      router.push(result.byAdministrator ? "/admin/anuncios" : "/minha-conta/anuncios");
    }
    catch (error) {
      console.error("Error deleting ad:", error);
      alert("Erro ao excluir anúncio. Tente novamente.");
    }
    finally {
      setIsDeleting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={value => !isDeleting && handleOpenChange(value)}>
      <DialogTrigger asChild>
        <Button variant="destructive" size="sm" className="gap-2">
          <Trash2 className="size-4" />
          Excluir
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Excluir Anúncio</DialogTitle>
          <DialogDescription>
            Tem certeza que deseja excluir este anúncio? Esta ação não pode ser
            desfeita.
          </DialogDescription>
        </DialogHeader>
        {refusal && <p role="alert" id={`${reasonId}-hint`} className="text-sm">{refusal.error}</p>}
        {refusal?.reasonRequired && (
          <div className="space-y-2">
            <Label htmlFor={reasonId}>Motivo</Label>
            <Textarea id={reasonId} autoFocus required maxLength={500} value={reason} aria-describedby={`${reasonId}-hint`} onChange={event => setReason(event.target.value)} />
          </div>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline" disabled={isDeleting}>
              Cancelar
            </Button>
          </DialogClose>
          <Button
            variant="destructive"
            onClick={handleDelete}
            disabled={isDeleting || (refusal?.reasonRequired === true && !reason.trim())}
          >
            {isDeleting ? "Excluindo..." : "Excluir"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
