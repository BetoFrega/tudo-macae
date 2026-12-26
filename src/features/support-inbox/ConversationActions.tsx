"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@tudomacae/react-primitives/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@tudomacae/react-primitives/dialog";
import { deleteConversation, settleConversation } from "./actions";
import type { ConversationResult } from "./replyOutcome";

const failure = "Não foi possível concluir. Tente novamente.";

function DeleteDialog({ conversationId, person }: { conversationId: string; person: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function confirm() {
    setPending(true);
    setError("");
    const { success } = await deleteConversation(conversationId).catch((): ConversationResult => ({ success: false }));
    if (success) return router.replace("/admin/mensagens?apagada=1");
    setError(failure);
    setPending(false);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          wrap
          className="min-h-11"
        >
          Apagar conversa
        </Button>
      </DialogTrigger>
      {/* It renders outside the page's own `ph-no-capture`. */}
      <DialogContent className="ph-no-capture">
        <DialogHeader>
          <DialogTitle>Apagar esta conversa?</DialogTitle>
          <DialogDescription className="wrap-anywhere">
            {`O número, o nome e todas as mensagens de ${person} saem do site para sempre. No WhatsApp da pessoa nada muda.`}
          </DialogDescription>
        </DialogHeader>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" wrap className="min-h-11" disabled={pending} onClick={() => setOpen(false)}>Cancelar</Button>
          <Button type="button" variant="destructive" wrap className="min-h-11" disabled={pending} onClick={() => void confirm()}>{pending ? "Apagando…" : "Apagar"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ConversationActions({ conversationId, person, seenUntil, waiting }: { conversationId: string; person: string; seenUntil: number; waiting: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ status?: string; error?: string }>({});

  async function settle() {
    if (pending) return;
    setPending(true);
    const { success } = await settleConversation({ conversationId, seenUntil }).catch((): ConversationResult => ({ success: false }));
    setPending(false);
    setMessage(success ? { status: "A conversa saiu da lista de espera." } : { error: failure });
    if (success) router.refresh();
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-3">
        {/* It stays after the wait ends, so the focus on it is not lost. */}
        {(waiting || message.status) && (
          <Button
            type="button"
            variant="outline"
            wrap
            className="
              min-h-11
              aria-disabled:opacity-50
            "
            aria-disabled={pending || !waiting}
            onClick={() => waiting && void settle()}
          >
            Não precisa de resposta
          </Button>
        )}
        <Button type="button" variant="outline" wrap className="min-h-11" onClick={() => router.refresh()}>Atualizar</Button>
        <DeleteDialog conversationId={conversationId} person={person} />
      </div>
      {message.error && <p role="alert" className="text-sm text-destructive">{message.error}</p>}
      <p
        role="status"
        className="
          text-sm font-medium text-primary
          empty:hidden
        "
      >
        {waiting ? undefined : message.status}
      </p>
    </div>
  );
}
