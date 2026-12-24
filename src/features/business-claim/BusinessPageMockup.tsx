import { ImagePlus, Phone, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { presentAdText } from "@tudomacae/ads/adText";
import { businessCanonicalPath, businessMetadataDescription, type ResolvedBusinessActivity } from "@tudomacae/advertiser-identity/businessPresentation";
import { formatPhoneNumber } from "@tudomacae/advertiser-identity/phonePresentation";
import { BusinessAdministrationStatus } from "@tudomacae/advertiser-identity/presentation";
import { WhatsAppIcon } from "@tudomacae/react-primitives/whatsapp-icon";
import { PublicImage } from "@/integrations/public-images/PublicImage";
import { DEFAULT_SOCIAL_IMAGE } from "@/lib/socialMetadata";
import type { PageDraftContact } from "./pageDraft";

export interface MockedBusiness {
  id: string;
  title: string;
  description?: string;
  photoURL?: string;
  contacts: PageDraftContact[];
}

function Photo({ src, alt, width, height, className }: { src: string; alt: string; width: number; height: number; className: string }) {
  return (
    <PublicImage
      src={src}
      alt={alt}
      width={width}
      height={height}
      className={`
        object-cover
        ${className}
      `}
    />
  );
}

function Space({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <p className={`
      rounded-lg border-2 border-dashed border-primary/40 bg-primary/5 p-3
      text-sm/6 text-foreground
      ${className}
    `}
    >
      {children}
    </p>
  );
}

function Contacts({ contacts }: { contacts: PageDraftContact[] }) {
  return (
    <ul aria-label="Contatos" className="space-y-3">
      {contacts.map((contact, index) => (
        <li
          key={index}
          className={`
            flex min-h-12 items-center gap-3 rounded-lg px-4 py-2 font-semibold
            ${contact.isWhatsapp
          ? "bg-success text-white"
          : `border border-primary text-primary`}
          `}
        >
          {contact.isWhatsapp
            ? (
                <WhatsAppIcon
                  aria-hidden
                  className="size-6 shrink-0"
                />
              )
            : (
                <Phone
                  aria-hidden
                  className="size-6 shrink-0"
                />
              )}
          <span className="flex min-w-0 flex-col leading-tight wrap-anywhere">
            <span>{contact.isWhatsapp ? "Chamar no WhatsApp" : "Ligar"}</span>
            {" "}
            <span className="text-sm font-normal">{formatPhoneNumber(contact.number)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function Page({ business, activities, photo, children }: { business: MockedBusiness; activities: ResolvedBusinessActivity[]; photo: ReactNode; children: ReactNode }) {
  return (
    <div className="
      space-y-4 rounded-xl border border-border bg-background p-4 shadow-sm
      sm:p-6
    "
    >
      {business.photoURL
        ? (
            <Photo
              src={business.photoURL}
              alt={`Foto de ${business.title}`}
              width={96}
              height={96}
              className="size-24 rounded-2xl"
            />
          )
        : photo}
      <h3 className="text-2xl font-bold tracking-tight wrap-anywhere">{business.title}</h3>
      {children}
      {activities.length > 0 && (
        <ul aria-label="Áreas de atuação" className="flex flex-wrap gap-2">
          {activities.map(activity => (
            <li
              key={`${activity.categoryId}:${activity.subcategoryId}`}
              className="
                rounded-md bg-primary/10 px-3 py-2 text-sm font-semibold
                text-primary
              "
            >
              {`${activity.categoryName} › ${activity.subcategoryName}`}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Description({ text }: { text: string }) {
  return <p className="wrap-anywhere whitespace-pre-line text-muted-foreground">{presentAdText(text)}</p>;
}

/** The public page as it is, without its links. */
export function CurrentPage({ business, activities }: { business: MockedBusiness; activities: ResolvedBusinessActivity[] }) {
  return (
    <Page
      business={business}
      activities={activities}
      photo={(
        <div className="
          grid size-24 place-items-center rounded-2xl bg-primary/10 text-primary
        "
        >
          <UserRound aria-hidden="true" className="size-10" />
        </div>
      )}
    >
      {business.description && <Description text={business.description} />}
      <Contacts contacts={business.contacts} />
      <BusinessAdministrationStatus isClaimable />
      <p className="font-semibold">Sem anúncios publicados agora</p>
    </Page>
  );
}

/** The page with what the person wrote, and a space for each thing still missing. Never shows the owner's badge: the claim is not approved. */
export function ImprovedPage({ business, activities }: { business: MockedBusiness; activities: ResolvedBusinessActivity[] }) {
  return (
    <Page
      business={business}
      activities={activities}
      photo={(
        <Space className="flex items-center gap-3">
          <ImagePlus aria-hidden="true" className="size-8 shrink-0 text-primary" />
          Espaço para a sua foto ou o seu logotipo
        </Space>
      )}
    >
      {business.description
        ? <Description text={business.description} />
        : <Space>Espaço para contar o que você faz, os horários e o bairro</Space>}
      {business.contacts.length > 0 ? <Contacts contacts={business.contacts} /> : <Space>Espaço para o seu telefone</Space>}
      <div>
        <p className="font-semibold">Anúncios deste negócio</p>
        <div className="
          mt-2 grid grid-cols-[repeat(auto-fit,minmax(min(8rem,100%),1fr))]
          gap-3
        "
        >
          <Space>Espaço para um produto, com foto e preço</Space>
          <Space>Espaço para um serviço ou uma promoção</Space>
        </div>
      </div>
    </Page>
  );
}

/** The card WhatsApp builds from the page's own link metadata. */
export function WhatsAppLink({ business, origin }: { business: MockedBusiness; origin: string }) {
  return (
    <>
      <div className="rounded-xl bg-[#efe7dd] p-4">
        <div className="
          ml-auto max-w-sm overflow-hidden rounded-lg bg-[#d9fdd3] p-1.5
          text-[#111b21] shadow-sm
        "
        >
          <div className="overflow-hidden rounded-md bg-[#cdf0c7]">
            {business.photoURL
              ? (
                  <Photo
                    src={business.photoURL}
                    alt={`Foto de ${business.title}`}
                    width={600}
                    height={315}
                    className="aspect-[1.91] w-full"
                  />
                )
              : (
                  <Photo
                    src={DEFAULT_SOCIAL_IMAGE.url}
                    alt="Imagem do Tudo Macaé"
                    width={600}
                    height={315}
                    className="aspect-[1.91] w-full"
                  />
                )}
            <div className="space-y-1 p-3">
              <h3 className="font-semibold wrap-anywhere">{business.title}</h3>
              <p className="text-sm wrap-anywhere">{businessMetadataDescription(business)}</p>
              <p className="text-sm wrap-anywhere">{new URL(origin).host}</p>
            </div>
          </div>
          <p className="p-2 wrap-anywhere">
            {`Conheça ${business.title} no Tudo Macaé: `}
            <span className="text-[#075e9c] underline">{`${origin}${businessCanonicalPath(business)}`}</span>
          </p>
        </div>
      </div>
      <p className="mt-3 text-sm/6 text-muted-foreground">
        Sem foto, o link chega com a imagem do Tudo Macaé. Com foto, chega com a sua.
      </p>
    </>
  );
}
