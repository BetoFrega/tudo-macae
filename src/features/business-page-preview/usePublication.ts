"use client";

import { useRouter } from "next/navigation";
import posthog from "posthog-js";
import { useState } from "react";
import { businessPagePreviewEvent } from "@tudomacae/advertiser-identity/businessAnalytics";
import type { BusinessCreationSurface } from "@tudomacae/advertiser-identity/discovery";
import { createAdvertiserProfile } from "@/features/advertiser-profile/actions/createAdvertiserProfile";
import { getAdvertiserProfile } from "@/features/advertiser-profile/actions/getAdvertiserProfile";
import { uploadProfilePhoto } from "@/features/advertiser-profile/actions/uploadProfilePhoto";
import { notifyAccountReminderChanged } from "@/features/authentication/accountReminderEvents";
import { isNamed, useNewPageDraft, type NewPageDraft } from "./newPageDraft";

/** A draft that can be published. */
export type NamedDraft = NewPageDraft & { title: string; id: string };
type Published = NonNullable<NewPageDraft["published"]>;
type CreatedPage = Pick<Published, "profileId" | "withEarlierAnswers">;

/**
 * A page starts at this revision. The photo is first sent to it, whatever the page's revision is by then: an earlier attempt,
 * whose answer was lost, may have created the page, and a photo chosen there since must not be replaced.
 */
const firstRevision = 1;
const photoNotSent = "A foto não foi enviada. Tente de novo.";
const earlierAnswersNotice = "Ela foi publicada na tentativa anterior, com as respostas daquela hora. Abra para mudar o que for preciso.";

function namedDraft(draft: NewPageDraft | null): NamedDraft | undefined {
  return draft?.id && draft.title && isNamed(draft.title) ? { ...draft, title: draft.title.trim(), id: draft.id } : undefined;
}

/** Publishes the kept draft once and then sends its photo. */
export function usePublication(surface: BusinessCreationSurface) {
  const router = useRouter();
  const store = useNewPageDraft();
  // The draft being, or already, published. It holds the screen after the kept one is erased.
  const [held, setHeld] = useState<{ draft: NamedDraft; notice?: string }>();
  const holds = held && (!store.draft || store.draft.id === held.draft.id) ? held : undefined;
  const draft = holds?.draft ?? namedDraft(store.draft);

  /** What the browser keeps of this draft. Another tab may have erased it and started the next one, which stays. */
  function keptOf(id: string) {
    const kept = store.latest();
    return kept?.id === id ? kept : undefined;
  }

  /** Erases the draft and leaves on screen the page that exists. */
  function settle(settled: NamedDraft, published: Published, notice?: string) {
    if (keptOf(settled.id)) store.discard();
    setHeld({ draft: { ...settled, photo: undefined, published }, ...(notice ? { notice } : {}) });
  }

  function finish(finished: NamedDraft, published: Published) {
    if (published.withEarlierAnswers) return settle(finished, published, earlierAnswersNotice);
    settle(finished, published);
    router.push(`/minha-conta/perfis/${published.profileId}/concluido`);
  }

  /** The person may have changed the page before sending the photo again. One that already has a photo keeps it. */
  async function sendToChangedPage(sent: NamedDraft, published: Published, photo: string) {
    const page = await getAdvertiserProfile(published.profileId);
    if (!page) return { published, result: { outcome: "retry" as const, reason: photoNotSent } };
    if (page.photoURL) return { published, result: { outcome: "refused" as const, reason: "A sua página já tem uma foto. Para trocar, toque em “Mudar texto, contato ou foto”." } };
    const current = { ...published, revision: page.revision ?? 1, uploadId: crypto.randomUUID() };
    if (keptOf(sent.id)) store.change({ published: current });
    return { published: current, result: await uploadKeptPhoto(current, photo) };
  }

  async function deliverPhoto(sent: NamedDraft, published: Published, photo: string) {
    const result = await uploadKeptPhoto(published, photo);
    if (result.outcome !== "page_changed") return { published, result };
    return sendToChangedPage(sent, published, photo).catch((error: unknown) => {
      console.error("New page read failed", { reason: error instanceof Error ? error.name : "unknown" });
      return { published, result };
    });
  }

  async function sendPhoto(sent: NamedDraft, before: Published, photo: string) {
    const { published, result } = await deliverPhoto(sent, before, photo);
    if (result.outcome === "sent") return finish(sent, published);
    if (result.outcome === "refused") return settle(sent, published, published.withEarlierAnswers ? `${earlierAnswersNotice} ${result.reason}` : result.reason);
    setHeld({ draft: { ...sent, published }, notice: result.reason });
  }

  /** The same publication answers in every tab that sent it; only the first one to record it reports it. */
  function record(created: NamedDraft, page: CreatedPage): Published {
    const published = { ...page, revision: firstRevision, uploadId: crypto.randomUUID() };
    const kept = keptOf(created.id);
    if (!kept) return published;
    if (kept.published) return kept.published;
    store.change({ published });
    reportPublished(page.profileId, { surface, hasPhoto: Boolean(created.photo) });
    return published;
  }

  async function publish(sent: NamedDraft, form: FormData) {
    setHeld({ draft: sent });
    const page = await createPage(form).catch((error: unknown) => {
      setHeld(undefined);
      throw error;
    });
    notifyAccountReminderChanged();
    const published = record(sent, page);
    if (sent.photo) await sendPhoto(sent, published, sent.photo);
    else finish(sent, published);
  }

  return { draft, notice: holds?.notice, publish, sendPhoto, finish };
}

async function createPage(form: FormData): Promise<CreatedPage> {
  const result = await createAdvertiserProfile(form);
  if (result.success) return { profileId: result.profileId };
  if (result.outcome === "already_created") return { profileId: result.profileId, withEarlierAnswers: true };
  throw new Error(`Unexpected refusal of a business: ${result.outcome}`);
}

function reportPublished(businessId: string, { surface, hasPhoto }: { surface: BusinessCreationSurface; hasPhoto: boolean }) {
  // The same event as the registration form, so that both ways of registering are counted together.
  posthog.capture("advertiser_profile_created", { contact_count: 1, has_new_photo: hasPhoto, source_surface: surface, cta_variant: "page_preview" });
  const event = businessPagePreviewEvent({ source: surface, step: "published", businessId });
  posthog.capture(event.name, event.properties);
}

type PhotoDelivery = { outcome: "sent" } | { outcome: "retry" | "refused" | "page_changed"; reason: string };

/** The upload id stays with the draft, so sending again after a lost answer does not send a second photo. */
async function uploadKeptPhoto({ profileId, revision, uploadId }: Published, photo: string): Promise<PhotoDelivery> {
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
    console.error("New page photo upload failed", { reason: error instanceof Error ? error.name : "unknown" });
    return { outcome: "retry", reason: photoNotSent };
  }
}
