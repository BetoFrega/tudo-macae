"use client";

import { useId, useState, type ReactNode, type RefObject } from "react";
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
  /** Gets the focus back on closing, when no `DialogTrigger` opens the dialog. */
  openerRef?: RefObject<HTMLElement | null>;
}

function submitLabel(isDeleting: boolean, failed: boolean) {
  if (isDeleting) return "Excluindo...";
  return failed ? "Tentar excluir novamente" : "Excluir";
}

/**
 * Stays open until the deletion answers, so no answer is lost. A failed call keeps the reason typed so far, and each
 * attempt removes the previous message, except the request for a reason, which describes the field still on screen:
 * an unchanged alert is not announced again.
 */
export function DeleteAdDialog({ adId, open, onOpenChange, onDeleted, children, openerRef }: DeleteAdDialogProps) {
  const [isDeleting, setIsDeleting] = useState(false);
  const [refusal, setRefusal] = useState<{ reasonRequired: boolean; error: string }>();
  const [failed, setFailed] = useState(false);
  const [reason, setReason] = useState("");
  const reasonId = useId();

  const changeOpen = (value: boolean) => {
    setRefusal(undefined);
    setFailed(false);
    setReason("");
    onOpenChange(value);
  };

  const handleDelete = async () => {
    setIsDeleting(true);
    setFailed(false);
    setRefusal(current => current?.reasonRequired ? current : undefined);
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
      setFailed(true);
    }
    finally {
      setIsDeleting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={value => !isDeleting && changeOpen(value)}>
      {children}
      <DialogContent
        startAtTop
        {...openerRef && {
          onCloseAutoFocus: (event) => {
            event.preventDefault();
            openerRef.current?.focus();
          },
        }}
        className="
          max-h-[85vh] overflow-y-auto p-[min(1.5rem,24px)] wrap-anywhere
        "
      >
        <DialogHeader>
          <DialogTitle className="max-sm:px-[min(1.5rem,24px)]">Excluir Anúncio</DialogTitle>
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
        {failed && <p role="alert" className="text-sm text-destructive">Não foi possível excluir o anúncio. Tente novamente.</p>}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline" wrap disabled={isDeleting}>
              Cancelar
            </Button>
          </DialogClose>
          <Button
            variant="destructive"
            wrap
            onClick={handleDelete}
            disabled={isDeleting || (refusal?.reasonRequired === true && !reason.trim())}
          >
            {submitLabel(isDeleting, failed)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
