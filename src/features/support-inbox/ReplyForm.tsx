"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { Button } from "@tudomacae/react-primitives/button";
import { Label } from "@tudomacae/react-primitives/label";
import { Textarea } from "@tudomacae/react-primitives/textarea";
import { replyToConversation } from "./actions";
import type { ReplyResult } from "./replyOutcome";

const notices = {
  sent: "Resposta enviada.",
  unconfirmed: "O WhatsApp não confirmou o envio. Confira a situação na conversa antes de escrever de novo.",
};
const errors = {
  failed: "O WhatsApp recusou a resposta. Seu texto continua aqui: tente de novo.",
  window_closed: "As 24 horas para responder terminaram, e a resposta não foi enviada.",
  not_found: "Esta conversa foi apagada.",
  repeated: "Uma resposta deste envio já está na conversa. Confira antes de enviar de novo.",
  unavailable: "Não foi possível concluir. Tente de novo: a pessoa não recebe a mesma resposta duas vezes.",
};

function describe(result: ReplyResult): { notice: string; error?: undefined } | { notice?: undefined; error: string } {
  if (result.status === "invalid") return { error: result.message };
  if (result.status === "sent" || result.status === "unconfirmed") return { notice: notices[result.status] };
  return { error: errors[result.status] };
}

/** `seenUntil` is the person's last message on screen: answering does not dismiss one that arrived later. */
export function ReplyForm({ conversationId, seenUntil, deadline }: { conversationId: string; seenUntil: number; deadline: string }) {
  const router = useRouter();
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const replyId = useRef<string>(undefined);
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ notice?: string | undefined; error?: string | undefined }>({});

  async function submit() {
    if (pending) return;
    setPending(true);
    setMessage({});
    // Kept until an answer arrives, so trying again after a lost connection never sends twice.
    replyId.current ??= crypto.randomUUID();
    const result = await replyToConversation({ conversationId, replyId: replyId.current, text, seenUntil }).catch((): ReplyResult => ({ status: "unavailable" }));
    const described = describe(result);
    if (result.status !== "unavailable") replyId.current = undefined;
    if (described.notice) setText("");
    setMessage(described);
    setPending(false);
    field.current?.focus();
    // A refresh would replace the form, and with it the reason and the typed text.
    if (!["invalid", "window_closed", "not_found"].includes(result.status)) router.refresh();
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <Label htmlFor={id}>Sua resposta</Label>
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">{`Vai para o WhatsApp da pessoa. Você pode responder até ${deadline}.`}</p>
      <Textarea
        ref={field}
        id={id}
        value={text}
        rows={4}
        readOnly={pending}
        onChange={event => setText(event.target.value)}
        aria-invalid={message.error ? true : undefined}
        aria-describedby={message.error ? `${id}-hint ${id}-error` : `${id}-hint`}
      />
      {message.error && (
        <p
          id={`${id}-error`}
          role="alert"
          className="text-sm text-destructive"
        >
          {message.error}
        </p>
      )}
      <p
        role="status"
        className="
          text-sm font-medium text-primary
          empty:hidden
        "
      >
        {message.notice}
      </p>
      <Button
        type="submit"
        wrap
        className="
          min-h-11
          aria-disabled:opacity-50
        "
        aria-disabled={pending}
      >
        {pending ? "Enviando…" : "Enviar resposta"}
      </Button>
    </form>
  );
}
