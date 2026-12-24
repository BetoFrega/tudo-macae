"use client";

import { Plus, Trash2 } from "lucide-react";
import { useRef, useState, type ChangeEvent } from "react";
import { formatPhoneNumber, normalizePhoneInput } from "@tudomacae/advertiser-identity/phonePresentation";
import { processImage, validateImageFile, VALID_IMAGE_TYPES_ACCEPT } from "@tudomacae/media/imageProcessing";
import { Button } from "@tudomacae/react-primitives/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@tudomacae/react-primitives/dialog";
import { Input } from "@tudomacae/react-primitives/input";
import { Label } from "@tudomacae/react-primitives/label";
import { Textarea } from "@tudomacae/react-primitives/textarea";
import type { MockedBusiness } from "./BusinessPageMockup";
import type { PageDraft, PageDraftContact, usePageDraft } from "./pageDraft";

// Browsers keep about 5 MB per site; as base64, a photo of this size leaves room for the drafts of several pages.
const photoBytes = 400 * 1024;
const maxContacts = 3;
const photoFailure = "Não conseguimos abrir esta foto. Tente outra, em JPEG ou PNG.";

function dataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error("Photo reading failed"));
    reader.readAsDataURL(file);
  });
}

function PhotoField({ hasDraftPhoto, choosePhoto, removePhoto }: { hasDraftPhoto: boolean } & Pick<ReturnType<typeof usePageDraft>, "choosePhoto" | "removePhoto">) {
  const [error, setError] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const validation = validateImageFile(file);
    setError(validation.error);
    if (!validation.isValid) return;
    try {
      await choosePhoto(processImage(file, photoBytes, "image/jpeg").then(dataUrl));
    }
    catch (failure) {
      console.error("Page draft photo processing failed", { reason: failure instanceof Error ? failure.name : "unknown" });
      setError(photoFailure);
    }
  }
  return (
    <div className="space-y-2">
      <Label htmlFor="draft-photo">Foto</Label>
      <Input
        ref={input}
        id="draft-photo"
        type="file"
        accept={VALID_IMAGE_TYPES_ACCEPT}
        className="min-h-11"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "draft-photo-error" : undefined}
        onChange={choose}
      />
      {error && (
        <p
          id="draft-photo-error"
          role="alert"
          className="text-sm text-destructive"
        >
          {error}
        </p>
      )}
      {hasDraftPhoto && (
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={() => {
            removePhoto();
            if (input.current) input.current.value = "";
            input.current?.focus();
          }}
        >
          Tirar esta foto
        </Button>
      )}
    </div>
  );
}

function ContactFields({ contacts, change }: { contacts: PageDraftContact[]; change: (fields: PageDraft) => void }) {
  const add = useRef<HTMLButtonElement>(null);
  const replace = (index: number, contact: PageDraftContact) => change({ contacts: contacts.map((current, position) => position === index ? contact : current) });
  return (
    <fieldset className="space-y-3">
      <legend className="font-medium">Telefones</legend>
      <p id="draft-contacts-hint" className="text-sm text-muted-foreground">Escreva com o DDD. Telefone fixo também vale: o WhatsApp não é obrigatório.</p>
      {contacts.map((contact, index) => (
        <div key={index} className="flex flex-wrap items-center gap-2">
          <Input
            type="tel"
            inputMode="tel"
            autoComplete="off"
            aria-label={`Telefone ${index + 1}`}
            aria-describedby="draft-contacts-hint"
            className="min-h-11 min-w-0 flex-[1_1_9rem]"
            value={formatPhoneNumber(contact.number)}
            onChange={event => replace(index, { ...contact, number: normalizePhoneInput(event.target.value) })}
          />
          <label className="flex min-h-11 items-center gap-2">
            <input type="checkbox" className="size-5" checked={contact.isWhatsapp} aria-label={`O telefone ${index + 1} é WhatsApp`} onChange={event => replace(index, { ...contact, isWhatsapp: event.target.checked })} />
            É WhatsApp
          </label>
          <Button
            type="button"
            variant="ghost"
            className="min-h-11 min-w-11"
            aria-label={`Tirar o telefone ${index + 1}`}
            onClick={() => {
              change({ contacts: contacts.filter((_, position) => position !== index) });
              add.current?.focus();
            }}
          >
            <Trash2 aria-hidden="true" className="size-4 text-destructive" />
          </Button>
        </div>
      ))}
      <Button
        ref={add}
        type="button"
        variant="outline"
        className="h-auto min-h-11 whitespace-normal"
        aria-disabled={contacts.length >= maxContacts}
        onClick={() => contacts.length < maxContacts && change({ contacts: [...contacts, { number: "", isWhatsapp: false }] })}
      >
        <Plus aria-hidden="true" />
        {contacts.length < maxContacts ? "Adicionar telefone" : "Máximo de 3 telefones"}
      </Button>
    </fieldset>
  );
}

function DiscardDraft({ discard }: { discard: () => void }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="h-auto min-h-11 whitespace-normal"
        >
          Apagar o que escrevi
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Apagar o que você escreveu?</DialogTitle>
          <DialogDescription>A foto, a descrição e os telefones que você mudou aqui saem deste aparelho. A página de hoje não muda.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild><Button variant="outline" className="min-h-11">Cancelar</Button></DialogClose>
          <DialogClose asChild>
            <Button
              variant="destructive"
              className="min-h-11"
              onClick={discard}
            >
              Apagar
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function draftStatus(hasDraft: boolean, { stored, preparingPhoto }: { stored: boolean; preparingPhoto: boolean }) {
  if (preparingPhoto) return "Preparando a foto…";
  if (!hasDraft) return "Você ainda não mudou nada.";
  return stored ? "Guardado neste aparelho." : "Este navegador não deixou guardar. Se você sair desta página, o que escreveu se perde.";
}

export function PageDraftForm({ improved, pageDraft }: { improved: MockedBusiness; pageDraft: ReturnType<typeof usePageDraft> }) {
  const { draft, change, discard } = pageDraft;
  const status = useRef<HTMLParagraphElement>(null);
  // A new key empties the chosen file and its error, which live in the field and not in the draft.
  const [photoField, setPhotoField] = useState(0);
  return (
    <form
      aria-labelledby="page-draft-title"
      className="min-w-0 space-y-5"
      onSubmit={event => event.preventDefault()}
    >
      <h3 id="page-draft-title" className="text-lg font-semibold">Experimente</h3>
      <PhotoField key={photoField} hasDraftPhoto={draft?.photo !== undefined} choosePhoto={pageDraft.choosePhoto} removePhoto={pageDraft.removePhoto} />
      <div className="space-y-2">
        <Label htmlFor="draft-description">Descrição</Label>
        <Textarea
          id="draft-description"
          rows={4}
          maxLength={1000}
          value={improved.description ?? ""}
          onChange={event => change({ description: event.target.value })}
        />
      </div>
      <ContactFields contacts={draft?.contacts ?? improved.contacts} change={change} />
      <p ref={status} role="status" tabIndex={-1} className="text-sm">{draftStatus(draft !== null, pageDraft)}</p>
      {draft && (
        <DiscardDraft discard={() => {
          discard();
          setPhotoField(current => current + 1);
          // The trigger leaves with the draft, so the dialog has nowhere to return the focus.
          setTimeout(() => status.current?.focus());
        }}
        />
      )}
    </form>
  );
}
