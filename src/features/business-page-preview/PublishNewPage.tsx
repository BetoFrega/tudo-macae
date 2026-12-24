"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import posthog from "posthog-js";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { businessPagePreviewEvent } from "@tudomacae/advertiser-identity/businessAnalytics";
import { businessPagePreviewPath, type BusinessCreationSurface } from "@tudomacae/advertiser-identity/discovery";
import { useProfilePhoto, type ActivityAreaCategory } from "@tudomacae/advertiser-identity/ui";
import { Button } from "@tudomacae/react-primitives/button";
import { Label } from "@tudomacae/react-primitives/label";
import { Loading } from "@/components/ui/loading";
import { createAdvertiserProfile } from "@/features/advertiser-profile/actions/createAdvertiserProfile";
import { uploadProfilePhoto } from "@/features/advertiser-profile/actions/uploadProfilePhoto";
import { notifyAccountReminderChanged } from "@/features/authentication/accountReminderEvents";
import { IdentityIntegration } from "@/integrations/advertiser-identity/IdentityIntegration";
import type { PageDraftContact } from "@/features/business-claim/pageDraft";
import { isNamed, useNewPageDraft, type NewPageDraft } from "./newPageDraft";
import { phoneAnswer } from "./phoneAnswer";
import { PhoneField } from "./PhoneField";

interface PublishNewPageProps {
  categories: ActivityAreaCategory[];
  surface: BusinessCreationSurface;
}

const neverChanges = () => () => undefined;

/** Publishes, with the account just created, the page this browser kept. */
export function PublishNewPage(props: PublishNewPageProps) {
  // The server cannot see the draft, so it would answer that there is none.
  const inBrowser = useSyncExternalStore(neverChanges, () => true, () => false);
  if (!inBrowser) return <Loading />;
  return (
    <IdentityIntegration commands={{ uploadPhoto: uploadProfilePhoto }}>
      <KeptPage {...props} />
    </IdentityIntegration>
  );
}

/** A draft that can be published. */
type NamedDraft = NewPageDraft & { title: string; operationId: string };

function KeptPage(props: PublishNewPageProps) {
  const store = useNewPageDraft();
  const kept = store.draft;
  // What is being, or was, published. Publishing erases the kept draft, and this copy holds the screen after that.
  const [held, setHeld] = useState<NamedDraft>();
  const draft = held && (!kept || kept.operationId === held.operationId) ? held : kept;
  const named = isNamed(draft?.title);
  useEffect(() => {
    // One id from the opening of the form until the draft is erased: neither a second tap nor a second tab creates a second page.
    if (named && !draft?.operationId) store.change({ operationId: crypto.randomUUID() });
  });
  if (!draft || !named) return (
    <div className="space-y-4">
      <h1 className="text-3xl font-semibold tracking-tight">Vamos montar a sua página</h1>
      <p>Não achamos o que você escreveu neste aparelho. Responda quatro perguntas rápidas e volte para publicar.</p>
      <Button asChild className="h-auto min-h-11 whitespace-normal"><Link href={businessPagePreviewPath(props.surface)}>Começar</Link></Button>
    </div>
  );
  if (!draft.operationId) return <Loading />;
  return (
    <PublicationForm
      {...props}
      // The router shows this form again after the person goes back and changes an answer; the photo is read only when the form mounts.
      key={`${draft.operationId} ${draft.photo ?? ""}`}
      draft={{ ...draft, title: draft.title!.trim(), operationId: draft.operationId }}
      hold={setHeld}
      discard={store.discard}
    />
  );
}

function chosenPhoto(preview: string) {
  const bytes = Uint8Array.from(atob(preview.slice(preview.indexOf(",") + 1)), character => character.charCodeAt(0));
  return { file: new File([bytes], "foto.jpg", { type: "image/jpeg" }), preview };
}

function keptContact(draft: NewPageDraft) {
  return draft.contacts?.find(({ number }) => phoneAnswer(number).outcome === "valid");
}

type Problem = "area" | "contact" | "technical";

/** What stands between a page already created and its address. */
type Leftover = "photo" | "earlier_answers";

function publicationData(draft: NamedDraft, { area, contact }: { area: string; contact: PageDraftContact }) {
  const [categoryId, subcategoryId] = area.split(":");
  const form = new FormData();
  form.append("identityType", "business");
  form.append("operationId", draft.operationId);
  form.append("title", draft.title);
  form.append("description", draft.description?.trim() ?? "");
  form.append("contacts", JSON.stringify([contact]));
  form.append("activityAreas", JSON.stringify([{ categoryId, subcategoryId }]));
  return form;
}

function PublicationForm({ categories, surface, draft, hold, discard }: PublishNewPageProps & { draft: NamedDraft; hold: (draft: NamedDraft | undefined) => void; discard: () => void }) {
  const router = useRouter();
  const kept = keptContact(draft);
  const [area, setArea] = useState("");
  const [typed, setTyped] = useState<PageDraftContact>({ number: draft.contacts?.[0]?.number ?? "", isWhatsapp: false });
  const [problem, setProblem] = useState<Problem>();
  const [publishing, setPublishing] = useState(false);
  const [created, setCreated] = useState<{ id: string; leftover?: Leftover }>();
  const [initialPhoto] = useState(() => draft.photo ? chosenPhoto(draft.photo) : undefined);
  const photo = useProfilePhoto(undefined, initialPhoto);
  const contact = kept ?? typed;
  const finish = (profileId: string) => router.push(`/minha-conta/perfis/${profileId}/concluido`);

  function reportPublished(businessId: string) {
    // The same event as the registration form, so that both ways of registering are counted together.
    posthog.capture("advertiser_profile_created", { contact_count: 1, has_new_photo: Boolean(initialPhoto), source_surface: surface, cta_variant: "page_preview" });
    const event = businessPagePreviewEvent({ source: surface, step: "published", businessId });
    posthog.capture(event.name, event.properties);
  }

  async function publish() {
    const result = await createAdvertiserProfile(publicationData(draft, { area, contact }));
    if (!result.success && result.outcome !== "already_created") throw new Error(`Unexpected refusal of a business: ${result.outcome}`);
    discard();
    notifyAccountReminderChanged();
    if (!result.success) return setCreated({ id: result.profileId, leftover: "earlier_answers" });
    reportPublished(result.profileId);
    if (!await photo.uploadPhoto(result)) return setCreated({ id: result.profileId, leftover: "photo" });
    setCreated({ id: result.profileId });
    finish(result.profileId);
  }

  function missingAnswer(): Problem | undefined {
    if (!area) return "area";
    return phoneAnswer(contact.number).outcome === "valid" ? undefined : "contact";
  }

  async function submit() {
    const missing = missingAnswer();
    setProblem(missing);
    // The key press that submits also decides where the person goes on: the field to answer.
    if (missing) return document.getElementById(missing === "area" ? "tipo" : "contato")?.focus();
    setPublishing(true);
    hold(draft);
    try {
      await publish();
    }
    catch (error) {
      console.error("New page publication failed", { reason: error instanceof Error ? error.name : "unknown" });
      hold(undefined);
      setProblem("technical");
    }
    finally {
      setPublishing(false);
    }
  }

  useEffect(() => document.getElementById("tipo")?.focus(), []);

  if (created) return <CreatedPage {...created} photo={photo} finish={() => finish(created.id)} />;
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
      {!kept && <ContactFields contact={typed} refused={problem === "contact"} change={setTyped} />}
      {problem === "technical" && (
        <p role="alert" className="rounded-md border border-destructive p-3">Não conseguimos publicar agora. O que você escreveu continua guardado aqui. Tente de novo.</p>
      )}
      <Button
        type="submit"
        size="lg"
        disabled={publishing}
        className="h-auto min-h-12 w-full whitespace-normal"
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

function CreatedPage({ id, leftover, photo, finish }: { id: string; leftover?: Leftover; photo: ReturnType<typeof useProfilePhoto>; finish: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <div className="space-y-4">
      <h1
        ref={heading}
        tabIndex={-1}
        className="text-3xl font-semibold tracking-tight"
      >
        Sua página já está publicada
      </h1>
      {leftover && (
        <p role="alert">
          {leftover === "photo"
            ? photo.uploadError
            : "Ela foi publicada na tentativa anterior, com as respostas daquela hora. Abra para mudar o que for preciso."}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        {photo.hasPendingPhotoUpload && (
          <Button type="button" className="h-auto min-h-11 whitespace-normal" disabled={photo.uploadingPhoto} onClick={() => void photo.retryPhotoUpload(finish)}>Enviar a foto de novo</Button>
        )}
        <Button
          asChild
          variant="outline"
          className="h-auto min-h-11 whitespace-normal"
        >
          <Link href={`/minha-conta/perfis/${id}/editar`}>Mudar texto, contato ou foto</Link>
        </Button>
      </div>
    </div>
  );
}
