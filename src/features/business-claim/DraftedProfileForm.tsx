"use client";

import posthog from "posthog-js";
import { useRef, useState, type ComponentProps } from "react";
import { businessClaimPreviewEvent } from "@tudomacae/advertiser-identity/businessAnalytics";
import AdvertiserProfileForm from "@/features/advertiser-profile/components/AdvertiserProfileForm";
import { DiscardDraft } from "./PageDraftForm";
import { usePageDraft, type PageDraft } from "./pageDraft";

type ProfileFormProps = ComponentProps<typeof AdvertiserProfileForm>;
type EditedProfile = NonNullable<ProfileFormProps["initialData"]>;

function chosenPhoto(preview: string) {
  const bytes = Uint8Array.from(atob(preview.slice(preview.indexOf(",") + 1)), character => character.charCodeAt(0));
  return { file: new File([bytes], "foto.jpg", { type: "image/jpeg" }), preview };
}

function withDraft(profile: EditedProfile, { description, contacts }: PageDraft): EditedProfile {
  return { ...profile, ...(description !== undefined ? { description } : {}), ...(contacts ? { contacts } : {}) };
}

/** The owner's edit form, filled with the draft this browser kept from before the claim. Only saving the form publishes the draft, and only then it leaves the browser. */
export function DraftedProfileForm({ profileId, initialData, ...form }: ProfileFormProps & { profileId: string; initialData: EditedProfile }) {
  const { draft: kept, discard } = usePageDraft(profileId);
  // The form keeps the draft it opened with: saving it, here or in another tab, takes the stored one away while this form is still in use.
  const [draft, setDraft] = useState<PageDraft | null>(null);
  const [saved, setSaved] = useState(false);
  const [erased, setErased] = useState(false);
  const status = useRef<HTMLParagraphElement>(null);
  if (!draft && kept && !erased) setDraft(kept);
  const photo = draft?.photo ? chosenPhoto(draft.photo) : undefined;
  if (!draft) {
    return (
      <AdvertiserProfileForm key="page" {...form} profileId={profileId} initialData={initialData}>
        {erased && <p ref={status} role="status" tabIndex={-1}>Apagamos o que você escreveu antes do pedido. O formulário mostra o que está na página hoje.</p>}
      </AdvertiserProfileForm>
    );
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
        const event = businessClaimPreviewEvent({ source: "account", businessId: profileId, step: "draft_published" });
        posthog.capture(event.name, event.properties);
      }}
    >
      {!saved && (
        <div className="space-y-3 rounded-lg border border-border p-4">
          <p>Preenchemos com o que você escreveu antes do pedido. Revise e salve para publicar na página.</p>
          <DiscardDraft discard={() => {
            discard();
            setDraft(null);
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
