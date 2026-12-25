"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { businessPagePreviewPath, type BusinessCreationSurface } from "@tudomacae/advertiser-identity/discovery";
import type { ActivityAreaCategory } from "@tudomacae/advertiser-identity/ui";
import { Button } from "@tudomacae/react-primitives/button";
import { Label } from "@tudomacae/react-primitives/label";
import { Loading } from "@/components/ui/loading";
import type { PageDraftContact } from "@/features/business-claim/pageDraft";
import { CreatedPage } from "./CreatedPage";
import { keptDraftId, type NewPageDraft } from "./newPageDraft";
import { phoneAnswer } from "./phoneAnswer";
import { PhoneField } from "./PhoneField";
import { photoSentElsewhere, usePhotoDelivery } from "./photoDelivery";
import { reportPublicationFailure } from "./reportPublicationFailure";
import { useLostFocus } from "./useLostFocus";
import { usePublication, type NamedDraft } from "./usePublication";

interface PublishNewPageProps {
  categories: ActivityAreaCategory[];
  surface: BusinessCreationSurface;
}

const neverChanges = () => () => undefined;

/** Publishes, with the account just created, the page this browser kept. */
export function PublishNewPage(props: PublishNewPageProps) {
  // The server cannot see the draft, so it would answer that there is none.
  const inBrowser = useSyncExternalStore(neverChanges, () => true, () => false);
  const container = useRef<HTMLDivElement>(null);
  const lostFocus = useLostFocus(container);
  return <div ref={container} {...lostFocus}>{inBrowser ? <KeptPage {...props} /> : <Loading />}</div>;
}

/** Remembers the draft kept when the person arrives, until they leave: the router hides the page it leaves, and whoever comes back comes from the preview of the current draft. */
function useArrival(remember: (draftId: string | undefined) => void) {
  useEffect(() => {
    // A page shown again may still hold the draft it rendered before it was hidden.
    remember(keptDraftId());
    return () => remember(undefined);
  }, [remember]);
}

/** Tells whether the draft is the one this page was opened for. Another tab may put a different one in its place, which the person has not seen here. */
function useDraftOfThisVisit(id: string | undefined) {
  const [opened, setOpened] = useState<string>();
  useArrival(setOpened);
  return opened === undefined || opened === id;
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
  const ofThisVisit = useDraftOfThisVisit(draft?.id);
  if (!draft) return (
    <div className="space-y-4">
      <h1 tabIndex={-1} className="text-3xl font-semibold tracking-tight">Vamos montar a sua página</h1>
      <p>Não achamos o que você escreveu neste aparelho. Responda quatro perguntas rápidas e volte para publicar.</p>
      <Button asChild wrap className="min-h-11"><Link href={businessPagePreviewPath(props.surface)}>Começar</Link></Button>
    </div>
  );
  const { published, photo } = draft;
  if (!published && !(ofThisVisit && draft.ready)) return <SeeBeforePublishing title={draft.title} surface={props.surface} />;
  // Each draft starts its own form.
  if (!published) return <PublicationForm key={draft.id} {...props} draft={draft} answersToPublish={answersToPublish} publish={publish} />;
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

type PublicationFormProps = PublishNewPageProps & Pick<ReturnType<typeof usePublication>, "answersToPublish" | "publish"> & { draft: NamedDraft };

function PublicationForm({ categories, draft, answersToPublish, publish }: PublicationFormProps) {
  const kept = keptContact(draft);
  const [area, setArea] = useState("");
  const [typed, setTyped] = useState<PageDraftContact>();
  const [problem, setProblem] = useState<Problem>();
  const [publishing, setPublishing] = useState(false);
  /** What was typed here, or the number to complete. A valid number the person removed in another tab must not come back. */
  const contactOf = (answers: NewPageDraft): PageDraftContact => keptContact(answers) ?? typed ?? { number: answers.contacts?.[0]?.number ?? "", isWhatsapp: false };

  function missingAnswer(contact: PageDraftContact): Problem | undefined {
    if (!area) return "area";
    return phoneAnswer(contact.number).outcome === "valid" ? undefined : "contact";
  }

  async function submit() {
    const answers = answersToPublish(draft);
    if (!answers) return;
    const contact = contactOf(answers);
    const missing = missingAnswer(contact);
    // The contact field may only appear now, because another tab removed the number.
    flushSync(() => setProblem(missing));
    // The key press that submits also decides where the person goes on: the field to answer.
    if (missing) return document.getElementById(missing === "area" ? "tipo" : "contato")?.focus();
    setPublishing(true);
    try {
      await publish(answers, publicationData(answers, { area, contact }));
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
      <BusinessTypeField
        categories={categories}
        area={area}
        refused={problem === "area"}
        choose={(chosen) => {
          setArea(chosen);
          setProblem(undefined);
        }}
      />
      {!kept && <ContactFields contact={contactOf(draft)} refused={problem === "contact"} change={setTyped} />}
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

function BusinessTypeField({ categories, area, refused, choose }: { categories: ActivityAreaCategory[]; area: string; refused: boolean; choose: (area: string) => void }) {
  return (
    <div className="space-y-3">
      <h1 className="text-3xl font-semibold tracking-tight"><label htmlFor="tipo">Que tipo de negócio é o seu?</label></h1>
      <p id="tipo-dica">Escolha o tipo de negócio. Se não achar o seu, escolha o mais próximo.</p>
      <select
        id="tipo"
        className="min-h-12 w-full rounded-md border bg-background px-3 text-lg"
        value={area}
        aria-invalid={refused || undefined}
        aria-describedby={refused ? "tipo-erro tipo-dica" : "tipo-dica"}
        onChange={event => choose(event.target.value)}
      >
        <option value="">Escolha</option>
        {categories.filter(category => category.isActive).map(category => (
          <optgroup key={category.id} label={category.name}>
            {category.subcategories.filter(subcategory => subcategory.isActive).map(subcategory => (
              <option key={subcategory.id} value={`${category.id}:${subcategory.id}`}>{subcategory.name}</option>
            ))}
          </optgroup>
        ))}
      </select>
      {refused && (
        <p
          id="tipo-erro"
          role="alert"
          className="text-sm text-destructive"
        >
          Escolha o tipo de negócio.
        </p>
      )}
    </div>
  );
}

function ContactFields({ contact, refused, change }: { contact: PageDraftContact; refused: boolean; change: (contact: PageDraftContact) => void }) {
  return (
    <div className="space-y-3">
      <Label htmlFor="contato" className="text-lg">Telefone para o cliente falar com você</Label>
      <p id="contato-dica" className="text-sm text-muted-foreground">Telefone fixo também vale. O número aparece na sua página.</p>
      <PhoneField id="contato" number={contact.number} refused={refused} describedBy="contato-dica" change={number => change({ ...contact, number })} />
      <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" className="size-5" checked={contact.isWhatsapp} onChange={event => change({ ...contact, isWhatsapp: event.target.checked })} />
        Este número tem WhatsApp
      </label>
    </div>
  );
}
