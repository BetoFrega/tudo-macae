"use client";

import { useId, useState } from "react";
import type { OpenReportGroup } from "@tudomacae/advertiser-identity/contentReport";
import { Button } from "@tudomacae/react-primitives/button";
import { ReasonField } from "@/features/moderation/ModerationPanelFields";
import { useModerationForm } from "@/features/moderation/useModerationForm";
import { closeReports } from "./actions";

const labels: Record<OpenReportGroup["state"], string> = { visible: "Encerrar e manter no site", hidden: "Encerrar e manter oculto", removed: "Encerrar" };

/** The outcome comes from what the content is now, so the button says it instead of asking. */
export function CloseReportsForm({ kind, id, title, state, reports, answers }: { kind: OpenReportGroup["kind"]; id: string; title: string; state: OpenReportGroup["state"]; reports: string[]; answers: boolean }) {
  const fieldId = useId();
  const [reason, setReason] = useState("");
  const [invalid, setInvalid] = useState(false);
  const { pending, error, submit } = useModerationForm();

  async function close() {
    setInvalid(!reason.trim());
    if (!reason.trim()) {
      document.getElementById(fieldId)?.focus();
      return;
    }
    await submit("close", () => closeReports({ kind, id, reports, reason }), "Denúncias encerradas.");
  }

  return (
    <div className="space-y-4 border-t border-border pt-4">
      <ReasonField
        id={fieldId}
        value={reason}
        invalid={invalid}
        hint={answers ? "Quem se identificou recebe este motivo por e-mail. Não cite outras denúncias." : "O motivo fica no histórico."}
        onChange={(value) => {
          setReason(value);
          setInvalid(false);
        }}
      />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="button" className="min-h-11" disabled={pending !== undefined} aria-label={`${labels[state]}: ${title}`} onClick={() => void close()}>
        {pending ? "Registrando…" : labels[state]}
      </Button>
    </div>
  );
}
