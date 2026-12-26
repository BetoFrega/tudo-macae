"use client";

import { useId, useState } from "react";
import { reportsPerDecision, type OpenReportGroup } from "@tudomacae/advertiser-identity/contentReport";
import { Button } from "@tudomacae/react-primitives/button";
import { useAnnounceDecision } from "@/components/admin-list/QueueDecisions";
import { HideFields, ReasonField, type HideChoice } from "@/features/moderation/ModerationPanelFields";
import { formatSaoPauloDateTime } from "@tudomacae/civil-time";
import { useModerationForm } from "@/features/moderation/useModerationForm";
import { closeReports } from "./actions";

const labels: Record<OpenReportGroup["state"], string> = { visible: "Encerrar e manter no site", hidden: "Encerrar e manter oculto", trashed: "Encerrar", removed: "Encerrar" };
const decided: Record<OpenReportGroup["state"], string> = { visible: "O conteúdo continua no site.", hidden: "O conteúdo continua oculto.", trashed: "O conteúdo está na lixeira do dono, que pode restaurá-lo.", removed: "O conteúdo já não está no site." };

function hintOf(answers: boolean, tellsOwner: boolean) {
  if (tellsOwner) return `${answers ? "Quem se identificou e o dono recebem" : "O dono recebe"} este motivo por e-mail. Não diga quem denunciou nem cite outras denúncias.`;
  return answers ? "Quem se identificou recebe este motivo por e-mail. Não cite outras denúncias." : "O motivo fica no histórico.";
}

type Preventive = OpenReportGroup["preventive"];

/** What would change the decision and does not show on the content's page. */
function BeforeDeciding({ state, review, answered }: { state: OpenReportGroup["state"]; review: NonNullable<Preventive>["review"]; answered: boolean }) {
  return (
    <>
      {review && (
        <div className="space-y-1">
          <p className="font-medium">{`O dono pediu revisão em ${formatSaoPauloDateTime(review.requestedAt)}`}</p>
          <p className="wrap-anywhere whitespace-pre-line">{review.message}</p>
          <p className="text-sm text-muted-foreground">{answered ? "Esta decisão responde ao pedido." : "O dono não vai receber resposta a este pedido."}</p>
        </div>
      )}
      {state === "trashed" && <p>O dono pode restaurar este conteúdo. Para que ele não volte ao site, abra e oculte antes de encerrar.</p>}
    </>
  );
}

const settled = (preventive: Preventive, hide: HideChoice) => (preventive ? { hide: { ...hide, ...(preventive.review ? { reviewedAt: preventive.review.requestedAt } : {}) } } : {});

/** The outcome comes from what the content is now, so the button says it instead of asking. */
export function CloseReportsForm({ kind, id, title, state, preventive, reports, answers }: { kind: OpenReportGroup["kind"]; id: string; title: string; state: OpenReportGroup["state"]; preventive: Preventive; reports: string[]; answers: boolean }) {
  const fieldId = useId();
  const [reason, setReason] = useState("");
  const [hide, setHide] = useState<HideChoice>({ rule: preventive?.rule ?? "", withholdNotice: false });
  const [invalid, setInvalid] = useState(false);
  const announce = useAnnounceDecision();
  const { pending, error, submit } = useModerationForm();

  async function close() {
    setInvalid(!reason.trim());
    if (!reason.trim()) {
      document.getElementById(fieldId)?.focus();
      return;
    }
    const confirmation = `Denúncias sobre “${title}” encerradas. ${decided[state]}`;
    if (await submit("close", () => closeReports({ kind, id, state, reason, ...settled(preventive, hide), reports: reports.slice(0, reportsPerDecision) }), confirmation)) announce(confirmation);
  }

  return (
    <div className="space-y-4 border-t border-border pt-4">
      <BeforeDeciding state={state} review={preventive?.review} answered={!hide.withholdNotice} />
      {preventive && <HideFields id={`${fieldId}-rule`} value={hide} invalid={false} canNotify={preventive.canNotify} onChange={setHide} />}
      <ReasonField
        id={fieldId}
        value={reason}
        invalid={invalid}
        hint={hintOf(answers, preventive?.canNotify === true && !hide.withholdNotice)}
        onChange={(value) => {
          setReason(value);
          setInvalid(false);
        }}
      />
      {reports.length > reportsPerDecision && <p>{`Esta decisão encerra as ${reportsPerDecision} denúncias mais antigas. Ainda ficam na fila: ${reports.length - reportsPerDecision}.`}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="button" wrap className="min-h-11" disabled={pending !== undefined} aria-label={`${labels[state]}: ${title}`} onClick={() => void close()}>
        {pending ? "Registrando…" : labels[state]}
      </Button>
    </div>
  );
}
