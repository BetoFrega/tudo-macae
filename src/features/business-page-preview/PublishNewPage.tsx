"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { flushSync } from "react-dom";
import { businessPagePreviewPath, type BusinessCreationSurface } from "@tudomacae/advertiser-identity/discovery";
import { ExistingBusinessNotice, useExistingBusinessCheck, type ActivityAreaCategory, TypeRequestField } from "@tudomacae/advertiser-identity/ui";
import { businessClaimPreviewPath } from "@tudomacae/advertiser-identity/businessPresentation";
import { Button } from "@tudomacae/react-primitives/button";
import { Loading } from "@/components/ui/loading";
import { IdentityIntegration } from "@/integrations/advertiser-identity/IdentityIntegration";
import type { PageDraftContact } from "@/features/business-claim/pageDraft";
import { CreatedPage } from "./CreatedPage";
import type { NewPageDraft } from "./newPageDraft";
import { phoneAnswer } from "./phoneAnswer";
import { BusinessTypeField, ContactFields } from "./PublicationFields";
import { photoSentElsewhere, usePhotoDelivery } from "./photoDelivery";
import { reportPublicationFailure } from "./reportPublicationFailure";
import { suggestedTypes } from "./suggestedTypes";
import { useLostFocus } from "./useLostFocus";
import { usePublication, type NamedDraft, type TypeSuggestion } from "./usePublication";

interface PublishNewPageProps {
  categories: ActivityAreaCategory[];
  surface: BusinessCreationSurface;
  /** The draft the person chose to publish. Another tab may have put a different one in its place. */
  chosenDraftId: string | undefined;
  /** The `business-type-request` release: the form also takes the name of a missing type. */
  canRequestType?: boolean | undefined;
}

const neverChanges = () => () => undefined;

/** Publishes, with the account just created, the page this browser kept. */
export function PublishNewPage(props: PublishNewPageProps) {
  // The server cannot see the draft, so it would answer that there is none.
  const inBrowser = useSyncExternalStore(neverChanges, () => true, () => false);
  const container = useRef<HTMLDivElement>(null);
  const lostFocus = useLostFocus(container);
  return <div ref={container} {...lostFocus}>{inBrowser ? <IdentityIntegration><KeptPage {...props} /></IdentityIntegration> : <Loading />}</div>;
}

/** The person sees the page of a draft before publishing it. */
function SeeBeforePublishing({ title, surface }: { title: string; surface: BusinessCreationSurface }) {
  return (
    <div className="space-y-4 wrap-anywhere">
      <h1 tabIndex={-1} className="text-3xl font-semibold tracking-tight">{`Antes, veja a página de ${title}`}</h1>
      <p>É o que está guardado agora neste aparelho. Confira a página e volte para publicar.</p>
      <Button asChild wrap className="min-h-11"><Link href={businessPagePreviewPath(surface)}>Ver a página</Link></Button>
    </div>
  );
}

function KeptPage(props: PublishNewPageProps) {
  const { draft, notice, answersToPublish, publish, sendPhoto, finish } = usePublication(props.surface);
  if (!draft) return (
    <div className="space-y-4">
      <h1 tabIndex={-1} className="text-3xl font-semibold tracking-tight">Vamos montar a sua página</h1>
      <p>Não achamos o que você escreveu neste aparelho. Responda quatro perguntas rápidas e volte para publicar.</p>
      <Button asChild wrap className="min-h-11"><Link href={businessPagePreviewPath(props.surface)}>Começar</Link></Button>
    </div>
  );
  const { published, photo } = draft;
  if (!published && !(draft.id === props.chosenDraftId && draft.ready)) return <SeeBeforePublishing title={draft.title} surface={props.surface} />;
  // Each draft starts its own form.
  if (!published) return <PublicationForm key={draft.id} categories={props.categories} canRequestType={props.canRequestType} draft={draft} answersToPublish={answersToPublish} publish={publish} />;
  return (
    <PublishedPage
      key={draft.id}
      draftId={draft.id}
      profileId={published.profileId}
      notice={notice}
      photo={photo ? { send: () => sendPhoto(draft, published), skip: () => finish(draft, published) } : undefined}
    />
  );
}

/** Stays the same element until another draft starts, so a change made by another tab does not move the focus. */
function PublishedPage({ draftId, profileId, notice, photo }: { draftId: string; profileId: string; notice: string | undefined; photo: { send: () => Promise<void>; skip: () => void } | undefined }) {
  const delivery = usePhotoDelivery(draftId);
  if (!photo) return <CreatedPage id={profileId} notice={notice} />;
  if (delivery.state === "checking") return <CreatedPage id={profileId} />;
  if (delivery.state === "elsewhere") return <CreatedPage id={profileId} notice={photoSentElsewhere} />;
  return <CreatedPage id={profileId} notice={notice ?? "Falta enviar a sua foto."} photo={{ send: () => delivery.act(photo.send), skip: () => void delivery.act(photo.skip) }} />;
}

function keptContact(draft: NewPageDraft) {
  return draft.contacts?.find(({ number }) => phoneAnswer(number).outcome === "valid");
}

type Problem = "area" | "contact" | "technical";

function publicationData(draft: NamedDraft, { area, contact }: { area: string; contact: PageDraftContact }) {
  const [categoryId, subcategoryId] = area.split(":");
  const form = new FormData();
  form.append("identityType", "business");
  form.append("operationId", draft.id);
  form.append("title", draft.title);
  form.append("description", draft.description?.trim() ?? "");
  form.append("contacts", JSON.stringify([contact]));
  form.append("activityAreas", JSON.stringify([{ categoryId, subcategoryId }]));
  return form;
}

type PublicationFormProps = Pick<PublishNewPageProps, "categories" | "canRequestType"> & Pick<ReturnType<typeof usePublication>, "answersToPublish" | "publish"> & { draft: NamedDraft };

function PublicationForm({ categories, canRequestType, draft, answersToPublish, publish }: PublicationFormProps) {
  const kept = keptContact(draft);
  const [area, setArea] = useState("");
  /** The name of a missing type. It leaves the device only with the publication. */
  const [requestedType, setRequestedType] = useState("");
  const suggestions = suggestedTypes(draft.description ?? "", categories);
  const router = useRouter();
  const existingBusiness = useExistingBusinessCheck({
    title: draft.title,
    enabled: true,
    source: "page_preview",
    // The name stays on this device until the person asks to publish.
    checkWhileTyping: false,
  });
  const [typed, setTyped] = useState<PageDraftContact>();
  const [problem, setProblem] = useState<Problem>();
  const [publishing, setPublishing] = useState(false);
  /** What was typed here, or the number to complete. A valid number the person removed in another tab must not come back. */
  const contactOf = (answers: NewPageDraft): PageDraftContact => keptContact(answers) ?? typed ?? { number: answers.contacts?.[0]?.number ?? "", isWhatsapp: false };

  function missingAnswer(contact: PageDraftContact): Problem | undefined {
    if (!area) return "area";
    return phoneAnswer(contact.number).outcome === "valid" ? undefined : "contact";
  }

  /** The answers as the browser keeps them now, or the field still to answer. */
  function readyToPublish() {
    const answers = answersToPublish(draft);
    if (!answers) return;
    const contact = contactOf(answers);
    const missing = missingAnswer(contact);
    // The contact field may only appear now, because another tab removed the number.
    flushSync(() => {
      setProblem(missing);
      // The fields are locked while publishing, and a locked one takes no focus.
      if (missing) setPublishing(false);
    });
    // The key press that submits also decides where the person goes on: the field to answer.
    if (missing) return void document.getElementById(missing === "area" ? "tipo" : "contato")?.focus();
    return { answers, contact };
  }

  async function submit() {
    if (!readyToPublish()) return;
    setPublishing(true);
    try {
      if (!await existingBusiness.confirm()) return;
      // Read again: the check takes a while, and another tab may have changed the page meanwhile.
      const ready = readyToPublish();
      // A name changed meanwhile has not been checked: the person sees it before publishing.
      if (!ready || ready.answers.title !== draft.title) return;
      const taken: TypeSuggestion = suggestions.includes(area) ? "accepted" : "changed";
      await publish(ready.answers, publicationData(ready.answers, { area, contact: ready.contact }), suggestions.length ? taken : "none", requestedType.trim() || undefined);
    }
    catch (error) {
      reportPublicationFailure(error, "create_page", { operationId: draft.id });
      setProblem("technical");
    }
    finally {
      setPublishing(false);
    }
  }

  useEffect(() => document.getElementById("tipo")?.focus(), []);

  return (
    <form
      noValidate
      className="ph-no-capture space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <ExistingBusinessNotice
        check={existingBusiness}
        categories={categories}
        claimLabel="É o meu, ver a página"
        requiredText="Antes de publicar, diga se a página que já existe é a sua."
        openClaim={business => router.push(businessClaimPreviewPath(business))}
        focusNext={() => document.getElementById("tipo")?.focus()}
      />
      {/* Locked while publishing: a change made after the answers were read would be lost. */}
      <fieldset className="min-w-0 space-y-6" disabled={publishing}>
        <BusinessTypeField
          categories={categories}
          suggestions={suggestions}
          area={area}
          refused={problem === "area"}
          choose={(chosen) => {
            setArea(chosen);
            setProblem(undefined);
          }}
        />
        {canRequestType && <TypeRequestField value={requestedType} change={setRequestedType} hint="Escolha acima o mais próximo. A sua página vai ao ar agora e um administrador analisa o pedido." />}
        {!kept && <ContactFields contact={contactOf(draft)} refused={problem === "contact"} change={setTyped} />}
      </fieldset>
      {problem === "technical" && (
        <p role="alert" className="rounded-md border border-destructive p-3">Não conseguimos publicar agora. O que você escreveu continua guardado aqui. Tente de novo.</p>
      )}
      <Button
        wrap
        type="submit"
        size="lg"
        disabled={publishing}
        className="min-h-12 w-full"
      >
        {publishing ? "Publicando…" : "Publicar minha página"}
      </Button>
    </form>
  );
}
