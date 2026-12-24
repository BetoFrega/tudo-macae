"use client";

import posthog from "posthog-js";
import { useEffect, useRef, useState, useSyncExternalStore, type ComponentProps, type RefObject } from "react";
import { businessClaimPreviewEvent } from "@tudomacae/advertiser-identity/businessAnalytics";
import AdvertiserProfileForm from "@/features/advertiser-profile/components/AdvertiserProfileForm";
import { DiscardDraft } from "./PageDraftForm";
import { usePageDraft, type PageDraft } from "./pageDraft";

type ProfileFormProps = ComponentProps<typeof AdvertiserProfileForm>;
const subscribeToNothing = () => () => {};

type EditedProfile = NonNullable<ProfileFormProps["initialData"]>;

function chosenPhoto(preview: string) {
  const bytes = Uint8Array.from(atob(preview.slice(preview.indexOf(",") + 1)), character => character.charCodeAt(0));
  return { file: new File([bytes], "foto.jpg", { type: "image/jpeg" }), preview };
}

function withDraft(profile: EditedProfile, { description, contacts }: PageDraft): EditedProfile {
  return { ...profile, ...(description !== undefined ? { description } : {}), ...(contacts ? { contacts } : {}) };
}

/** The request that gave this account the page, or null. Past the limit the form opens without the draft, so a slow answer does not hold the edit. */
async function readApprovedRequest(businessId: string) {
  const response = await fetch(`/api/negocios/${encodeURIComponent(businessId)}/pedido-aprovado`, { signal: AbortSignal.timeout(3_000) });
  if (!response.ok) throw new Error("approved_request_unavailable");
  return (await response.json() as { request: number | null }).request;
}

/**
 * The draft the form opens with: undefined until decided, null for none. Only a browser that keeps a draft tied to a request asks the server about it.
 * The choice is made once: another tab may write, publish or erase the stored draft, and swapping forms would drop what is typed here.
 */
function useOpeningDraft(businessId: string, kept: PageDraft | null) {
  const hydrated = useSyncExternalStore(subscribeToNothing, () => true, () => false);
  const [draft, setDraft] = useState<PageDraft | null>();
  const [unconfirmed, setUnconfirmed] = useState(false);
  const checking = hydrated && draft === undefined && kept?.request !== undefined;
  if (hydrated && draft === undefined && !checking) setDraft(null);
  useEffect(() => {
    if (!checking) return;
    let current = true;
    readApprovedRequest(businessId).then(
      (request) => {
        if (current) setDraft(request === kept?.request ? kept : null);
      },
      () => {
        if (!current) return;
        setUnconfirmed(true);
        setDraft(null);
      },
    );
    return () => {
      current = false;
    };
  }, [businessId, checking, kept]);
  return { draft, checking, unconfirmed, forget: () => setDraft(null) };
}

function OpeningNotice({ erased, unconfirmed, status }: { erased: boolean; unconfirmed: boolean; status: RefObject<HTMLParagraphElement | null> }) {
  if (erased) return <p ref={status} role="status" tabIndex={-1}>Apagamos o que você escreveu antes do pedido. O formulário mostra o que está na página hoje.</p>;
  if (unconfirmed) return <p role="status">Não conseguimos abrir agora o que você escreveu antes do pedido. Continua guardado neste aparelho; recarregue a página para tentar de novo.</p>;
  return null;
}

/** The owner's edit form, filled with the draft this browser kept for the approved request. Only saving the form publishes the draft: the text leaves the browser once saved, the photo once uploaded. */
export function DraftedProfileForm({ profileId, initialData, ...form }: ProfileFormProps & { profileId: string; initialData: EditedProfile }) {
  const { draft: kept, change, discard } = usePageDraft(profileId);
  const { draft, checking, unconfirmed, forget } = useOpeningDraft(profileId, kept);
  const [saved, setSaved] = useState(false);
  const [erased, setErased] = useState(false);
  const published = useRef(false);
  const status = useRef<HTMLParagraphElement>(null);
  const photo = draft?.photo ? chosenPhoto(draft.photo) : undefined;
  if (checking) return <p role="status" className="mx-auto max-w-lg">Abrindo o que você escreveu antes do pedido…</p>;
  if (!draft) {
    return (
      <AdvertiserProfileForm key="page" {...form} profileId={profileId} initialData={initialData}>
        {(erased || unconfirmed) && <OpeningNotice erased={erased} unconfirmed={unconfirmed} status={status} />}
      </AdvertiserProfileForm>
    );
  }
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
        if (upload.step === "sending") change({ request: draft.request, photo: upload.preview });
        if (upload.step === "sent") capturePublished();
      }}
    >
      {!saved && (
        <div className="space-y-3 rounded-lg border border-border p-4">
          <p>Preenchemos com o que você escreveu antes do pedido. Revise e salve para publicar na página.</p>
          <DiscardDraft discard={() => {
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
