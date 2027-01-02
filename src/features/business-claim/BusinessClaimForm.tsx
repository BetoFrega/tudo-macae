"use client";

import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { processImage } from "@tudomacae/media/imageProcessing";
import type { BusinessClaimFieldErrors } from "@tudomacae/advertiser-identity/businessClaim";
import { Button } from "@tudomacae/react-primitives/button";
import { Input } from "@tudomacae/react-primitives/input";
import { Label } from "@tudomacae/react-primitives/label";
import { Textarea } from "@tudomacae/react-primitives/textarea";
import { submitBusinessClaim } from "./actions";
import type { BusinessClaimFormState } from "./formState";
import { KeptDraftNote } from "./KeptDraftNote";
import { copyDraftToSend } from "./pageDraft";

const initial: BusinessClaimFormState = { status: "idle" };
const maxPhotos = 3;
// Three photos of this size stay under the domain's 900 KB total, which keeps the request under the 1 MB Server Action limit.
const photoBytes = 300 * 1024;
const photoCountMessage = "Escolha de 1 a 3 fotos.";
const photoPreparationMessage = "Não conseguimos preparar estas fotos. Tente outras, em JPEG ou PNG.";

type Proof = "cnpj" | "photos";
type Describe = (field: keyof BusinessClaimFieldErrors, hint?: string) => string | undefined;

function FieldError({ id, message }: { id: string; message: string | undefined }) {
  return message ? <p id={id} className="text-sm text-destructive">{message}</p> : null;
}

/** Re-encoding shrinks phone photos and drops their metadata, such as the location where they were taken. A photo it cannot shrink would exceed the request limit, so it fails here. */
async function withSmallerPhotos(form: FormData, files: File[]) {
  form.delete("photos");
  for (const file of files) form.append("photos", await processImage(file, photoBytes));
  return form;
}

/**
 * Sends from the submit event because React empties a form submitted through its `action`, and a refused claim must keep what was typed.
 * A photo claim first checks the count and shrinks the photos in the browser.
 */
function useClaimSubmission(businessId: string, operationId: string) {
  const [state, action, pending] = useActionState(async (previous: BusinessClaimFormState, form: FormData) => {
    const draft = copyDraftToSend(businessId, operationId);
    const next = await submitBusinessClaim(businessId, previous, form);
    // A send without an answer may have opened the request, so only a later answer that says otherwise parts it from the draft.
    const unused = next.status === "submitted" ? !next.opened : next.status === "error" && !next.uncertain && !draft.repeated;
    if (unused) draft.discard();
    return next;
  }, initial);
  const [photoError, setPhotoError] = useState<string>();
  const [preparing, setPreparing] = useState(false);
  function submitCnpj(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    startTransition(() => action(form));
  }
  async function submitPhotos(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem("photos");
    if (!(input instanceof HTMLInputElement)) return;
    const files = Array.from(input.files ?? []);
    const invalid = files.length < 1 || files.length > maxPhotos;
    setPhotoError(invalid ? photoCountMessage : undefined);
    if (invalid) return input.focus();
    setPreparing(true);
    const prepared = await withSmallerPhotos(new FormData(event.currentTarget), files).catch(() => null);
    setPreparing(false);
    if (!prepared) {
      setPhotoError(photoPreparationMessage);
      return input.focus();
    }
    startTransition(() => action(prepared));
  }
  const errors: BusinessClaimFieldErrors = { ...(state.status === "error" ? state.fieldErrors : {}), ...(photoError ? { photos: photoError } : {}) };
  return { state, action, submitCnpj, submitPhotos, errors, busy: pending || preparing };
}

function ProofChoice({ proof, onChange }: { proof: Proof; onChange: (proof: Proof) => void }) {
  return (
    <fieldset className="space-y-2">
      <legend className="font-medium">Como você quer comprovar que o negócio é seu?</legend>
      <label className="flex min-h-11 items-center gap-2">
        <input type="radio" name="proof" value="cnpj" checked={proof === "cnpj"} onChange={() => onChange("cnpj")} />
        Pelo CNPJ do negócio
      </label>
      <label className="flex min-h-11 items-center gap-2">
        <input type="radio" name="proof" value="photos" checked={proof === "photos"} onChange={() => onChange("photos")} />
        Não tenho CNPJ: vou enviar a foto de um documento
      </label>
    </fieldset>
  );
}

function CnpjField({ error, describe }: { error: string | undefined; describe: Describe }) {
  return (
    <div className="space-y-2">
      <Label htmlFor="cnpj">CNPJ do negócio</Label>
      <Input
        id="cnpj"
        name="cnpj"
        inputMode="numeric"
        autoComplete="off"
        required
        maxLength={18}
        aria-invalid={error ? true : undefined}
        aria-describedby={describe("cnpj", "cnpj-hint")}
      />
      <p id="cnpj-hint" className="text-sm text-muted-foreground">Pode digitar com ou sem pontos, barra e traço.</p>
      <FieldError id="cnpj-error" message={error} />
    </div>
  );
}

function PhotosField({ error, describe }: { error: string | undefined; describe: Describe }) {
  return (
    <div className="space-y-2">
      <Label htmlFor="photos">Foto do documento com o bilhete</Label>
      <Input
        id="photos"
        name="photos"
        type="file"
        accept="image/*"
        multiple
        required
        className="min-h-11"
        aria-invalid={error ? true : undefined}
        aria-describedby={describe("photos", "photos-hint")}
      />
      <p id="photos-hint" className="text-sm text-muted-foreground">
        Fotografe juntos um documento em que você é o titular e que mostra o nome do negócio ou o telefone desta página (conta desse telefone, contrato de aluguel do ponto, licença ou registro em conselho profissional) e um papel escrito à mão com “Tudo Macaé”, a data de hoje e o e-mail da sua conta. Nota ou recibo em que você é cliente, fachada, cartão, produto e print de tela não valem. Até 3 fotos; só a equipe do Tudo Macaé vê.
      </p>
      <FieldError id="photos-error" message={error} />
    </div>
  );
}

/** `operationId` is fixed per rendered form, so a repeated send replays the same claim. `accountId` is the account the form was rendered for; the send is refused for any other. Photos appear only while their release is on. */
export function BusinessClaimForm({ businessId, accountId, operationId, photosEnabled = false }: { businessId: string; accountId: string; operationId: string; photosEnabled?: boolean }) {
  const { state, action, submitCnpj, submitPhotos, errors, busy } = useClaimSubmission(businessId, operationId);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.status === "error") formRef.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [state]);
  const [proof, setProof] = useState<Proof>("cnpj");
  if (state.status === "submitted") {
    return (
      <p role="status" className="mt-6 rounded-lg border border-border p-4">
        Pedido enviado. Vamos conferir as informações e avisar no e-mail da sua conta.
        <KeptDraftNote businessId={businessId} request={operationId} />
      </p>
    );
  }
  const describe: Describe = (field, hint) => [hint, errors[field] ? `${field}-error` : undefined].filter(Boolean).join(" ") || undefined;
  return (
    <form
      ref={formRef}
      action={action}
      onSubmit={proof === "photos" ? submitPhotos : submitCnpj}
      className="mt-6 space-y-5"
      noValidate
    >
      <input type="hidden" name="operationId" value={operationId} />
      <input type="hidden" name="accountId" value={accountId} />
      {state.status === "error" && (
        <p
          role="alert"
          className="font-medium text-destructive"
        >
          {state.message}
        </p>
      )}
      <div className="space-y-2">
        <Label htmlFor="responsibleName">Seu nome</Label>
        <Input
          id="responsibleName"
          name="responsibleName"
          autoComplete="name"
          required
          maxLength={120}
          aria-invalid={errors.responsibleName ? true : undefined}
          aria-describedby={describe("responsibleName")}
        />
        <FieldError id="responsibleName-error" message={errors.responsibleName} />
      </div>
      {photosEnabled && <ProofChoice proof={proof} onChange={setProof} />}
      {proof === "cnpj" ? <CnpjField error={errors.cnpj} describe={describe} /> : <PhotosField error={errors.photos} describe={describe} />}
      <div className="space-y-2">
        <Label htmlFor="note">Mensagem para a equipe (opcional)</Label>
        <Textarea
          id="note"
          name="note"
          maxLength={500}
          aria-invalid={errors.note ? true : undefined}
          aria-describedby={describe("note", "note-hint")}
        />
        <p id="note-hint" className="text-sm text-muted-foreground">Por exemplo, o melhor horário para ligarmos no telefone desta página.</p>
        <FieldError id="note-error" message={errors.note} />
      </div>
      <Button type="submit" className="min-h-11" disabled={busy}>
        {busy ? "Enviando…" : "Enviar pedido"}
      </Button>
    </form>
  );
}
