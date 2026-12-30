"use client";

import { useRouter } from "next/navigation";
import posthog from "@/integrations/analytics/posthog";
import { useState } from "react";
import { businessPagePreviewEvent } from "@tudomacae/advertiser-identity/businessAnalytics";
import type { BusinessCreationSurface } from "@tudomacae/advertiser-identity/discovery";
import { requestBusinessType } from "@/features/business-type-request/actions";
import { createAdvertiserProfile } from "@/features/advertiser-profile/actions/createAdvertiserProfile";
import { getAdvertiserProfile } from "@/features/advertiser-profile/actions/getAdvertiserProfile";
import { uploadProfilePhoto } from "@/features/advertiser-profile/actions/uploadProfilePhoto";
import { notifyAccountReminderChanged } from "@/features/authentication/accountReminderEvents";
import { isNamed, useNewPageDraft, type NewPageDraft } from "./newPageDraft";
import { whenPhotoDeliveryIsFree } from "./photoDelivery";
import { reportPublicationFailure } from "./reportPublicationFailure";

/** A draft that can be published. */
export type NamedDraft = NewPageDraft & { title: string; id: string };
type Published = NonNullable<NewPageDraft["published"]>;
type CreatedPage = Pick<Published, "profileId" | "withEarlierAnswers" | "typeNotRequested">;

/**
 * A page starts at this revision. The photo is first sent to it, whatever the page's revision is by then: an earlier attempt,
 * whose answer was lost, may have created the page, and a photo chosen there since must not be replaced.
 */
const firstRevision = 1;
/** What the person did with the types the site suggested, for the measurement. */
export type TypeSuggestion = "accepted" | "changed" | "none";
const photoNotSent = "A foto não foi enviada. Tente de novo.";
const earlierAnswersNotice = "Ela foi publicada na tentativa anterior, com as respostas daquela hora. Abra para mudar o que for preciso.";

/** What the person still has to know about a page that exists, before leaving this screen. */
function publicationNotice({ withEarlierAnswers, typeNotRequested }: Published, photoProblem?: string) {
  const notices = [
    withEarlierAnswers ? earlierAnswersNotice : undefined,
    typeNotRequested ? `Não recebemos o pedido do tipo “${typeNotRequested}”. A sua página está no ar.` : undefined,
    photoProblem,
  ].filter(Boolean);
  return notices.length ? notices.join(" ") : undefined;
}

function namedDraft(draft: NewPageDraft | null): NamedDraft | undefined {
  return draft?.id && draft.title && isNamed(draft.title) ? { ...draft, title: draft.title.trim(), id: draft.id } : undefined;
}

/** The draft being, or already, published. It holds the screen after the kept one is erased, here or by another tab that sent the photo. */
function useHeldDraft(kept: NamedDraft | undefined) {
  // `photoNotice` is about the photo still to send and goes away with it.
  const [held, setHeld] = useState<{ draft: NamedDraft; notice?: string; photoNotice?: string | undefined }>();
  if (kept?.published && held?.draft.id !== kept.id) setHeld({ draft: kept });
  if (!held || (kept && kept.id !== held.draft.id)) return { draft: kept, notice: undefined, setHeld };
  // The photo is always the kept one: a photo erased in another tab must be neither offered nor sent here.
  const photo = kept?.photo;
  return { draft: { ...held.draft, photo }, notice: photo ? held.photoNotice : held.notice, setHeld };
}

/** Publishes the kept draft once and then sends its photo. */
export function usePublication(surface: BusinessCreationSurface) {
  const router = useRouter();
  const store = useNewPageDraft();
  const { draft, notice, setHeld } = useHeldDraft(namedDraft(store.draft));

  /** What the browser keeps of this draft. Another tab may have erased it and started the next one, which stays. */
  function keptOf(id: string) {
    const kept = store.latest();
    return kept?.id === id ? kept : undefined;
  }

  /** Erases the draft and leaves on screen the page that exists. */
  function settle(settled: NamedDraft, published: Published, notice?: string) {
    if (keptOf(settled.id)) store.discard();
    setHeld({ draft: { ...settled, published }, ...(notice ? { notice } : {}) });
  }

  function finish(finished: NamedDraft, published: Published) {
    const notice = publicationNotice(published);
    if (notice) return settle(finished, published, notice);
    settle(finished, published);
    router.push(`/minha-conta/perfis/${published.profileId}/concluido?origem=previa`);
  }

  /** The person may have changed the page before sending the photo again. One that already has a photo keeps it. */
  async function sendToChangedPage(sent: NamedDraft, published: Published) {
    const page = await getAdvertiserProfile(published.profileId);
    if (!page) return { published, result: { outcome: "retry" as const, reason: photoNotSent } };
    if (page.photoURL) return { published, result: { outcome: "refused" as const, reason: "A sua página já tem uma foto. Para trocar, toque em “Mudar texto, contato ou foto”." } };
    const current = { ...published, revision: page.revision ?? 1, uploadId: crypto.randomUUID() };
    if (keptOf(sent.id)) store.change({ published: current });
    return { published: current, result: await sendKeptPhoto(sent, current) };
  }

  /** Reads the photo at each attempt, because another tab may have erased it since the last one. */
  async function sendKeptPhoto(sent: NamedDraft, published: Published): Promise<PhotoDelivery> {
    const photo = keptOf(sent.id)?.photo;
    return photo ? uploadPhoto(published, photo) : { outcome: "nothing_to_send" };
  }

  async function deliverPhoto(sent: NamedDraft, published: Published) {
    const result = await sendKeptPhoto(sent, published);
    if (result.outcome !== "page_changed") return { published, result };
    return sendToChangedPage(sent, published).catch((error: unknown) => {
      reportPublicationFailure(error, "read_page", { operationId: sent.id, profileId: published.profileId });
      return { published, result };
    });
  }

  async function sendPhoto(sent: NamedDraft, shown: Published) {
    // Another tab may have moved on to a new revision and upload since this one showed the page.
    const { published, result } = await deliverPhoto(sent, keptOf(sent.id)?.published ?? shown);
    if (result.outcome === "sent" || result.outcome === "nothing_to_send") return finish(sent, published);
    if (result.outcome === "refused") return settle(sent, published, publicationNotice(published, result.reason));
    const notice = publicationNotice(published);
    setHeld({ draft: { ...sent, published }, photoNotice: publicationNotice(published, result.reason), ...(notice ? { notice } : {}) });
  }

  /** The same publication answers in every tab that sent it; only the first one to record it reports it. */
  function record(created: NamedDraft, page: CreatedPage, typeSuggestion: TypeSuggestion): Published {
    const published = { ...page, revision: firstRevision, uploadId: crypto.randomUUID() };
    const kept = keptOf(created.id);
    if (!kept) return published;
    if (kept.published) return kept.published;
    // Only the photo is left to send: the other answers leave this browser with the publication.
    store.change({ published, description: undefined, contacts: undefined });
    reportPublished(page.profileId, { surface, hasPhoto: Boolean(kept.photo), typeSuggestion });
    return published;
  }

  /** The kept answers, which another tab may have changed after the form was shown; the form then shows them too. None when they are gone or already published. */
  function answersToPublish(shown: NamedDraft) {
    const kept = namedDraft(keptOf(shown.id) ?? null);
    store.refresh();
    return kept?.published ? undefined : kept;
  }

  async function publish(sent: NamedDraft, form: FormData, typeSuggestion: TypeSuggestion, requestedType?: string) {
    setHeld({ draft: sent });
    const page = await createPage(form).catch((error: unknown) => {
      setHeld(undefined);
      throw error;
    });
    notifyAccountReminderChanged();
    // The page exists by now, so a request that fails is told to the person and does not undo it.
    const requested = !requestedType || await requestBusinessType(page.profileId, requestedType).catch(() => false);
    const created = requested ? page : { ...page, typeNotRequested: requestedType };
    // Recording tells the other tabs that the page exists; by then they must also see that its photo is on the way.
    await whenPhotoDeliveryIsFree(sent.id, () => sendPhoto(sent, record(sent, created, typeSuggestion)));
  }

  return { draft, answersToPublish, notice, publish, sendPhoto, finish };
}

async function createPage(form: FormData): Promise<CreatedPage> {
  const result = await createAdvertiserProfile(form);
  if (result.success) return { profileId: result.profileId };
  if (result.outcome === "already_created") return { profileId: result.profileId, withEarlierAnswers: true };
  throw new Error(`Unexpected refusal of a business: ${result.outcome}`);
}

function reportPublished(businessId: string, { surface, hasPhoto, typeSuggestion }: { surface: BusinessCreationSurface; hasPhoto: boolean; typeSuggestion: TypeSuggestion }) {
  // The same event as the registration form, so that both ways of registering are counted together.
  posthog.capture("advertiser_profile_created", { contact_count: 1, has_new_photo: hasPhoto, source_surface: surface, cta_variant: "page_preview" });
  const event = businessPagePreviewEvent({ source: surface, step: "published", businessId });
  posthog.capture(event.name, { ...event.properties, type_suggestion: typeSuggestion });
}

type PhotoDelivery = { outcome: "sent" } | { outcome: "nothing_to_send" } | { outcome: "retry" | "refused" | "page_changed"; reason: string };

/** The upload id stays with the draft, so sending again after a lost answer does not send a second photo. */
async function uploadPhoto({ profileId, revision, uploadId }: Published, photo: string): Promise<PhotoDelivery> {
  const bytes = Uint8Array.from(atob(photo.slice(photo.indexOf(",") + 1)), character => character.charCodeAt(0));
  const form = new FormData();
  form.append("photo", new File([bytes], "foto.jpg", { type: "image/jpeg" }));
  form.append("uploadId", uploadId);
  try {
    const result = await uploadProfilePhoto(profileId, revision, form);
    if (result.success) return { outcome: "sent" };
    if (result.reason === "conflict") return { outcome: "page_changed", reason: photoNotSent };
    return { outcome: result.reason === "invalid_photo" ? "refused" : "retry", reason: `A foto não foi enviada: ${result.error}` };
  }
  catch (error) {
    reportPublicationFailure(error, "send_photo", { operationId: uploadId, profileId });
    return { outcome: "retry", reason: photoNotSent };
  }
}
