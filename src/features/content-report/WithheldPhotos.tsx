"use client";

import { useId, useState } from "react";
import type { ModerationTargetKind } from "@tudomacae/advertiser-identity/moderation";
import { Button } from "@tudomacae/react-primitives/button";
import { ReasonField } from "@/features/moderation/ModerationPanelFields";
import { useModerationForm } from "@/features/moderation/useModerationForm";
import { restorePhotos } from "./actions";
import { PhotoChoices } from "./PhotoChoices";

/** The photos of this content that are off the site, on the administrator's page for it. */
export function WithheldPhotos({ kind, id, photos }: { kind: ModerationTargetKind; id: string; photos: string[] }) {
  const fieldId = useId();
  const [chosen, setChosen] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [invalid, setInvalid] = useState(false);
  const { pending, error, confirmation, confirmationRef, submit } = useModerationForm();

  async function restore() {
    setInvalid(!reason.trim());
    if (!reason.trim()) {
      document.getElementById(fieldId)?.focus();
      return;
    }
    if (await submit("restore-photos", () => restorePhotos({ kind, id, photos: chosen, reason }), "Fotos devolvidas ao site.")) {
      setChosen([]);
      setReason("");
    }
  }

  return (
    <>
      {confirmation && <p ref={confirmationRef} tabIndex={-1} role="status">{confirmation}</p>}
      {photos.length > 0 && (
        <section
          aria-labelledby={`${fieldId}-title`}
          className="space-y-4 rounded-lg border border-border p-4"
        >
          <h3 id={`${fieldId}-title`} className="text-lg font-semibold">Fotos fora do site</h3>
          <PhotoChoices legend="Quais voltam?" action="Devolver" photos={photos} chosen={chosen} onChange={setChosen} />
          <ReasonField id={fieldId} value={reason} invalid={invalid} hint="O dono recebe este motivo por e-mail." onChange={setReason} />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="button" wrap className="min-h-11" disabled={chosen.length === 0 || pending !== undefined} onClick={() => void restore()}>
            {pending ? "Registrando…" : "Devolver ao site"}
          </Button>
        </section>
      )}
    </>
  );
}
