"use client";

import { useId, useState, type ReactNode } from "react";
import { Button } from "@tudomacae/react-primitives/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@tudomacae/react-primitives/dialog";
import { Label } from "@tudomacae/react-primitives/label";
import { Textarea } from "@tudomacae/react-primitives/textarea";
import { deleteAd } from "../actions/deleteAd";

interface DeleteAdDialogProps {
  adId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: (byAdministrator: boolean) => void;
  /** A `DialogTrigger`, when one element always opens the dialog. */
  children?: ReactNode;
}

function submitLabel(isDeleting: boolean, refusal: { reasonRequired: boolean } | undefined) {
  if (isDeleting) return "Excluindo...";
  return refusal && !refusal.reasonRequired ? "Tentar excluir novamente" : "Excluir";
}

/** Stays open until the deletion answers, so a refusal or a failure is never lost. */
export function DeleteAdDialog({ adId, open, onOpenChange, onDeleted, children }: DeleteAdDialogProps) {
  const [isDeleting, setIsDeleting] = useState(false);
  const [refusal, setRefusal] = useState<{ reasonRequired: boolean; error: string }>();
  const [reason, setReason] = useState("");
  const reasonId = useId();

  const changeOpen = (value: boolean) => {
    setRefusal(undefined);
    setReason("");
    onOpenChange(value);
  };

  const handleDelete = async () => {
    setIsDeleting(true);
    try {
      const result = await deleteAd(adId, reason);
      if (!result.success) {
        setRefusal(result);
        return;
      }
      changeOpen(false);
      onDeleted(result.byAdministrator);
    }
    catch (error) {
      console.error("Error deleting ad:", error);
      setRefusal({ reasonRequired: false, error: "Não foi possível excluir o anúncio. Tente novamente." });
    }
    finally {
      setIsDeleting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={value => !isDeleting && changeOpen(value)}>
      {children}
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Excluir Anúncio</DialogTitle>
          <DialogDescription>
            Tem certeza que deseja excluir este anúncio? Esta ação não pode ser
            desfeita.
          </DialogDescription>
        </DialogHeader>
        {refusal && (
          <p
            role="alert"
            id={`${reasonId}-hint`}
            className={refusal.reasonRequired
              ? `text-sm`
              : `text-sm text-destructive`}
          >
            {refusal.error}
          </p>
        )}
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
            {submitLabel(isDeleting, refusal)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
