"use client";

import { useId, useState } from "react";
import { reportsPerDecision, type OpenReportGroup } from "@tudomacae/advertiser-identity/contentReport";
import { Button } from "@tudomacae/react-primitives/button";
import { Checkbox } from "@tudomacae/react-primitives/checkbox";
import { Label } from "@tudomacae/react-primitives/label";
import { useAnnounceDecision } from "@/components/admin-list/QueueDecisions";
import { ReasonField } from "@/features/moderation/ModerationPanelFields";
import { useModerationForm } from "@/features/moderation/useModerationForm";
import { closeReports } from "./actions";
import { PhotoChoices } from "./PhotoChoices";

type State = OpenReportGroup["state"];
const labels: Record<State, string> = { visible: "Encerrar e manter no site", hidden: "Encerrar e manter oculto", trashed: "Encerrar", removed: "Encerrar" };
const decided: Record<State, string> = { visible: "O conteúdo continua no site.", hidden: "O conteúdo continua oculto.", trashed: "O conteúdo está na lixeira do dono, que pode restaurá-lo.", removed: "O conteúdo já não está no site." };

const photosCount = (count: number) => (count === 1 ? "1 foto" : `${count} fotos`);

function hintOf(answers: boolean, tellsOwner: boolean) {
  if (tellsOwner) return `${answers ? "Quem se identificou e o dono recebem" : "O dono recebe"} este motivo por e-mail. Não diga quem denunciou nem cite outras denúncias.`;
  return answers ? "Quem se identificou recebe este motivo por e-mail. Não cite outras denúncias." : "O motivo fica no histórico.";
}

function wording(state: State, removing: number, marked: number) {
  // Deleting the reported content leaves its marked photos where another record holds them.
  if (state === "removed" && marked > 0) return { label: labels[state], outcome: `O conteúdo denunciado foi apagado. ${removing > 0 ? `${photosCount(removing)} fora do site.` : "As fotos marcadas ficam no site."}` };
  if (state === "visible" && removing > 0) return { label: `Encerrar e tirar ${photosCount(removing)}`, outcome: `${photosCount(removing)} fora do site; o restante continua publicado.` };
  return { label: labels[state], outcome: decided[state] };
}

function NoticeChoice({ id, checked, onChange }: { id: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <div className="flex items-start gap-3">
      <Checkbox id={id} className="mt-1" checked={checked} onCheckedChange={value => onChange(value === true)} />
      <Label htmlFor={id} className="block leading-normal font-normal">Não avisar o dono sobre as fotos, porque a lei ou uma ordem proíbe.</Label>
    </div>
  );
}

/** Which of the marked photos leave, and whether the owner hears about it. */
function usePhotoDecision({ withheld, canNotify }: OpenReportGroup, marked: string[]) {
  // A photo already off the site stays off unless the administrator unchecks it.
  const [remove, setRemove] = useState(() => marked.filter(photo => withheld.includes(photo)));
  const [withholdNotice, setWithholdNotice] = useState(false);
  const removePhotos = remove.filter(photo => marked.includes(photo));
  const changed = marked.some(photo => removePhotos.includes(photo) !== withheld.includes(photo));
  return { removePhotos, setRemove, withholdNotice, setWithholdNotice, asksNotice: changed && canNotify, tellsOwner: changed && canNotify && !withholdNotice };
}

/** The outcome comes from what the content is now and the photos chosen, so the button says it instead of asking. */
export function CloseReportsForm({ group, title, marked, answers }: { group: OpenReportGroup; title: string; /** The photos that the reports marked. */ marked: string[]; answers: boolean }) {
  const { kind, id, state } = group;
  const fieldId = useId();
  const [reason, setReason] = useState("");
  const decision = usePhotoDecision(group, marked);
  const { removePhotos, withholdNotice } = decision;
  const [invalid, setInvalid] = useState(false);
  const announce = useAnnounceDecision();
  const { pending, error, submit } = useModerationForm();
  const { label, outcome } = wording(state, removePhotos.length, marked.length);

  async function close() {
    setInvalid(!reason.trim());
    if (!reason.trim()) {
      document.getElementById(fieldId)?.focus();
      return;
    }
    const confirmation = `Denúncias sobre “${title}” encerradas. ${outcome}`;
    const reports = group.reports.map(report => report.id).slice(0, reportsPerDecision);
    if (await submit("close", () => closeReports({ kind, id, state, reason, removePhotos, withholdNotice, reports }), confirmation)) announce(confirmation);
  }

  return (
    <div className="space-y-4 border-t border-border pt-4">
      {state === "trashed" && <p>O dono pode restaurar este conteúdo. Para que ele não volte ao site, abra e oculte antes de encerrar.</p>}
      {marked.length > 0 && <PhotoChoices legend="Quais fotos saem do site?" hint="Desmarcada fica no site, ou volta a ele." action="Tirar" photos={marked} chosen={removePhotos} onChange={decision.setRemove} />}
      {decision.asksNotice && <NoticeChoice id={`${fieldId}-notice`} checked={withholdNotice} onChange={decision.setWithholdNotice} />}
      <ReasonField
        id={fieldId}
        value={reason}
        invalid={invalid}
        hint={hintOf(answers, decision.tellsOwner)}
        onChange={(value) => {
          setReason(value);
          setInvalid(false);
        }}
      />
      {group.reports.length > reportsPerDecision && <p>{`Esta decisão encerra as ${reportsPerDecision} denúncias mais antigas. Ainda ficam na fila: ${group.reports.length - reportsPerDecision}.`}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="button" wrap className="min-h-11" disabled={pending !== undefined} aria-label={`${label}: ${title}`} onClick={() => void close()}>
        {pending ? "Registrando…" : label}
      </Button>
    </div>
  );
}
