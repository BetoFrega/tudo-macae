"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@tudomacae/react-primitives/button";
import { DialogTrigger } from "@tudomacae/react-primitives/dialog";
import { DeleteAdDialog } from "./DeleteAdDialog";

interface DeleteAdButtonProps {
  adId: string;
  onDialogOpenChange?: (open: boolean) => void;
}

export function DeleteAdButton({ adId, onDialogOpenChange }: DeleteAdButtonProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  const handleOpenChange = (value: boolean) => {
    setOpen(value);
    onDialogOpenChange?.(value);
  };

  return (
    <DeleteAdDialog
      adId={adId}
      open={open}
      onOpenChange={handleOpenChange}
      onDeleted={byAdministrator => router.push(byAdministrator ? "/admin/anuncios" : "/minha-conta/anuncios")}
    >
      <DialogTrigger asChild>
        <Button variant="destructive" size="sm" className="gap-2">
          <Trash2 className="size-4" />
          Excluir
        </Button>
      </DialogTrigger>
    </DeleteAdDialog>
  );
}
