"use client";

import posthog from "@/integrations/analytics/posthog";
import { useRef, useState, type ComponentProps, type RefObject } from "react";
import { businessClaimPreviewEvent } from "@tudomacae/advertiser-identity/businessAnalytics";
import AdvertiserProfileForm from "@/features/advertiser-profile/components/AdvertiserProfileForm";
import { discardChangesDescription, DiscardDraft } from "./PageDraftForm";
import { discardSentDraft, saveSentDraft, type PageDraft } from "./pageDraft";
import { unconfirmedDraftMessage, useOpeningDraft } from "./useOpeningDraft";

type ProfileFormProps = ComponentProps<typeof AdvertiserProfileForm>;
type OwnedProfileFormProps = ProfileFormProps & { profileId: string; initialData: EditedProfile };
type EditedProfile = NonNullable<ProfileFormProps["initialData"]>;

function chosenPhoto(preview: string) {
  const bytes = Uint8Array.from(atob(preview.slice(preview.indexOf(",") + 1)), character => character.charCodeAt(0));
  return { file: new File([bytes], "foto.jpg", { type: "image/jpeg" }), preview };
}

function withDraft(profile: EditedProfile, { description, contacts }: PageDraft): EditedProfile {
  return { ...profile, ...(description !== undefined ? { description } : {}), ...(contacts ? { contacts } : {}) };
}

function OpeningNotice({ erased, unconfirmed, status }: { erased: boolean; unconfirmed: boolean; status: RefObject<HTMLParagraphElement | null> }) {
  if (erased) return <p ref={status} role="status" tabIndex={-1}>Apagamos o que você escreveu antes do pedido. O formulário mostra o que está na página hoje.</p>;
  if (unconfirmed) return <p>{unconfirmedDraftMessage}</p>;
  return null;
}

/** Stays on the screen through every answer, so screen readers announce with what the form opened. */
function OpeningStatus({ checking, draft, unconfirmed }: ReturnType<typeof useOpeningDraft>) {
  return (
    <p role="status" className={checking ? "mx-auto max-w-lg" : "sr-only"}>
      {checking && "Abrindo o que você escreveu antes do pedido…"}
      {draft && "O formulário abriu com o que você escreveu."}
      {unconfirmed && "O formulário abriu com o que está na página, sem o que você escreveu."}
    </p>
  );
}

/** The owner's edit form, filled with the draft this browser kept for the approved request. Only saving the form publishes the draft: the text leaves the browser once saved, the photo once uploaded. */
export function DraftedProfileForm(props: OwnedProfileFormProps) {
  const opening = useOpeningDraft(props.profileId);
  return (
    <>
      <OpeningStatus {...opening} />
      {!opening.checking && <OpenedProfileForm {...props} opening={opening} />}
    </>
  );
}

function OpenedProfileForm({ profileId, initialData, opening: { draft, unconfirmed, forget }, ...form }: OwnedProfileFormProps & { opening: ReturnType<typeof useOpeningDraft> }) {
  const [saved, setSaved] = useState(false);
  const [erased, setErased] = useState(false);
  const published = useRef(false);
  const status = useRef<HTMLParagraphElement>(null);
  const photo = draft?.photo ? chosenPhoto(draft.photo) : undefined;
  if (!draft) {
    return (
      <AdvertiserProfileForm key="page" {...form} profileId={profileId} initialData={initialData}>
        {(erased || unconfirmed) && <OpeningNotice erased={erased} unconfirmed={unconfirmed} status={status} />}
      </AdvertiserProfileForm>
    );
  }
  const { request } = draft;
  const discard = () => discardSentDraft(profileId, request);
  function capturePublished() {
    if (published.current) return;
    published.current = true;
    const event = businessClaimPreviewEvent({ source: "account", businessId: profileId, step: "draft_published" });
    posthog.capture(event.name, event.properties);
  }
  return (
    <AdvertiserProfileForm
      key="draft"
      {...form}
      profileId={profileId}
      initialData={withDraft(initialData, draft)}
      {...(photo ? { chosenPhoto: photo } : {})}
      savedPath={`/minha-conta/perfis/${profileId}/concluido?origem=rascunho`}
      onSaved={() => {
        setSaved(true);
        discard();
        if (draft.description !== undefined || draft.contacts) capturePublished();
      }}
      onPhotoUpload={(upload) => {
        // Replaces the photo of the attempt before, so reopening the form brings back the one that did not arrive.
        discard();
        if (upload.step === "sent") capturePublished();
        if (upload.step !== "sending" || saveSentDraft(profileId, { request, photo: upload.preview })) return undefined;
        return "A foto só está nesta tela, porque o navegador não tem espaço para guardá-la. Se você recarregar ou fechar a página, vai precisar escolher a foto de novo.";
      }}
    >
      {!saved && (
        <div className="space-y-3 rounded-lg border border-border p-4">
          <p>Preenchemos com o que você escreveu antes do pedido. Revise e salve para publicar na página.</p>
          <DiscardDraft
            description={discardChangesDescription}
            discard={() => {
              discard();
              forget();
              setErased(true);
              // The trigger leaves with the draft, so the dialog has nowhere to return the focus.
              setTimeout(() => status.current?.focus());
            }}
          />
        </div>
      )}
    </AdvertiserProfileForm>
  );
}
