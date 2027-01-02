import type { Metadata } from "next";
import { LoaderCircle, Pencil, Plus, Trash2, User, Users } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@tudomacae/react-primitives/avatar";
import { Button } from "@tudomacae/react-primitives/button";
import { Card, CardContent, CardFooter, CardHeader } from "@tudomacae/react-primitives/card";
import { getTrashedAdvertiserProfiles, getUserAdvertiserProfiles } from "@/features/advertiser-profile/actions/getUserAdvertiserProfiles";
import { RestoreProfileButton, TrashProfileButton } from "@/features/advertiser-profile/components/ProfileTrashControls";
import { assessBusinessReferralsUseCase, assessBusinessesUseCase } from "@/packages/classifieds-api";
import { CatalogVisibility } from "@/features/advertiser-profile/components/CatalogVisibility";
import { SavedProfileNotice } from "@/features/advertiser-profile/components/SavedProfileNotice";
import { ModerationNotice } from "@/features/moderation/ModerationNotice";
import { identityTrashPurgeAt } from "@tudomacae/advertiser-identity/identityTrash";
import { formatSaoPauloDate } from "@tudomacae/civil-time";
import { businessReferralProgramVisible } from "@/integrations/advertiser-identity/businessReferralVisibility";
import { businessPointsStoreVisible } from "@/integrations/advertiser-identity/businessPointsStoreVisibility";
import { BusinessReferralProgress } from "@/features/business/BusinessReferral";
import { BusinessPromotionKit } from "@/features/business/BusinessPromotion";
import { promotedBusiness } from "@tudomacae/advertiser-identity/businessPromotion";
import { ownerCatalog, type OwnerCatalog } from "@/features/business-offering-catalog/ownerCatalog";
import { OwnerCatalogButton } from "@/features/business-offering-catalog/OwnerCatalogButton";
import { presentAdText } from "@tudomacae/ads/adText";
import { businessCanonicalPath, businessMissingRequirements } from "@tudomacae/advertiser-identity/businessPresentation";

export const metadata: Metadata = { title: "Meus negócios | Tudo Macaé" };

export default function AdvertiserProfilesPage({ searchParams }: PageProps<"/minha-conta/perfis">) {
  return (
    <main className="
      container mx-auto max-w-6xl px-4 py-8
      sm:px-6 sm:py-10
    "
    >
      <div className="
        mb-8 flex flex-col gap-6 border-b pb-6
        sm:flex-row sm:items-center sm:justify-between
      "
      >
        <h1 className="
          min-w-0 text-2xl/tight font-bold tracking-tight text-balance
          sm:text-3xl
        "
        >
          Meus negócios
        </h1>
        <Button
          asChild
          className="
            h-auto min-h-11 w-full py-2 whitespace-normal
            sm:w-auto
          "
        >
          <Link href="/minha-conta/perfis/novo">
            <Plus aria-hidden="true" />
            Criar negócio
          </Link>
        </Button>
      </div>
      <Suspense fallback={(
        <div
          role="status"
          className="
            flex min-h-48 items-center justify-center gap-3 text-sm
            text-muted-foreground
          "
        >
          <LoaderCircle
            aria-hidden="true"
            className="
              size-5
              motion-safe:animate-spin
            "
          />
          Carregando...
        </div>
      )}
      >
        <SavedProfileNotice searchParams={searchParams} />
        <UserProfiles />
        <TrashedProfiles />
      </Suspense>
    </main>
  );
}

const UserProfiles = async () => {
  const profiles = await getUserAdvertiserProfiles();
  const [readiness, referrals, catalogs, store] = await Promise.all([
    assessBusinessesUseCase(profiles),
    businessReferralProgramVisible().then(visible => visible ? assessBusinessReferralsUseCase(profiles) : []),
    Promise.all(profiles.map(profile => ownerCatalog(profile.id))),
    businessPointsStoreVisible(),
  ]);
  return (
    <div className={`
      grid items-stretch gap-6
      md:grid-cols-2
      lg:grid-cols-3
    `}
    >
      {profiles.map((profile, index) => (
        <ProfileCard
          key={profile.id}
          profile={profile}
          business={readiness[index]?.business}
          missing={readiness[index]?.missing ?? []}
          referral={referrals[index]}
          balance={store ? referrals[index]?.balance : undefined}
          catalog={catalogs[index]}
        />
      ))}
      {profiles.length === 0 && (
        <div className="
          col-span-full flex min-h-60 flex-col items-center justify-center gap-4
          rounded-xl border border-dashed px-6 py-10 text-center
        "
        >
          <Users aria-hidden="true" className="size-8 text-muted-foreground" />
          <p className="max-w-sm leading-relaxed text-muted-foreground">
            Você ainda não tem nenhum cadastro. Crie seu negócio ou perfil pessoal para publicar anúncios.
          </p>
        </div>
      )}
    </div>
  );
};

/** Profiles the account trashed, restorable until the purge date shown. Absent when the trash is empty. */
const TrashedProfiles = async () => {
  const trashed = await getTrashedAdvertiserProfiles();
  if (trashed.length === 0) return null;
  return (
    <section
      aria-labelledby="profile-trash-heading"
      className="mt-12 border-t pt-8"
    >
      <h2
        id="profile-trash-heading"
        className="flex items-center gap-2 text-xl font-semibold"
      >
        <Trash2 aria-hidden="true" className="size-5" />
        Lixeira
      </h2>
      <p className="mt-2 max-w-2xl text-sm/relaxed text-muted-foreground">
        O que está aqui e os anúncios ligados não aparecem no site. Restaure para voltar como estava.
      </p>
      <ul className="
        mt-6 grid gap-6
        md:grid-cols-2
        lg:grid-cols-3
      "
      >
        {trashed.map((profile) => {
          const title = profile.title || "Sem nome";
          return (
            <li key={profile.id}>
              <Card
                role="article"
                aria-label={title}
                className="min-w-0 gap-4 bg-muted/40"
              >
                <CardHeader>
                  <h3 className="text-lg/snug font-semibold wrap-anywhere">{title}</h3>
                </CardHeader>
                <CardContent>
                  <p className="text-sm/relaxed">
                    Apagado de vez em
                    {" "}
                    <strong>{formatSaoPauloDate(identityTrashPurgeAt(profile.trashedAt!))}</strong>
                    , com os anúncios e o catálogo.
                  </p>
                </CardContent>
                <CardFooter className="mx-[min(1.5rem,24px)] border-t px-0 pt-4">
                  <RestoreProfileButton profileId={profile.id} title={title} />
                </CardFooter>
              </Card>
            </li>
          );
        })}
      </ul>
    </section>
  );
};

type AdvertiserProfile = Awaited<ReturnType<typeof getUserAdvertiserProfiles>>[number];
type BusinessReadiness = Awaited<ReturnType<typeof assessBusinessesUseCase>>[number];
type CatalogBusiness = NonNullable<BusinessReadiness["business"]>;
type ReferralProgress = Awaited<ReturnType<typeof assessBusinessReferralsUseCase>>[number];

function ProfileCard({ profile, business, missing, referral, catalog, balance }: {
  profile: AdvertiserProfile;
  business: BusinessReadiness["business"] | undefined;
  missing: Parameters<typeof businessMissingRequirements>[0];
  referral: ReferralProgress | undefined;
  catalog: OwnerCatalog | undefined;
  /** Present only with the points store on. */
  balance: number | undefined;
}) {
  const title = profile.title || "Sem nome";
  return (
    <Card
      role="article"
      aria-label={title}
      className="min-w-0 gap-4"
    >
      <CardHeader>
        <div className="flex items-start gap-3">
          <Avatar className="size-12 shrink-0">
            <AvatarImage src={profile.photoURL} alt={profile.title} />
            <AvatarFallback>
              <User aria-hidden="true" className="size-6" />
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 self-center">
            <h2 className="text-lg/snug font-semibold wrap-anywhere">{title}</h2>
            {profile.identityType === "personal" && (
              <p className="text-sm text-muted-foreground">
                Perfil pessoal
              </p>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-4">
        {profile.moderation
          ? <ModerationNotice kind="business" id={profile.id} title={title} moderation={profile.moderation} />
          : <CatalogVisibility visible={Boolean(business)} missing={missing} />}
        <p className="
          text-sm/relaxed wrap-anywhere whitespace-pre-line
          text-muted-foreground
        "
        >
          {presentAdText(profile.description || "Sem descrição")}
        </p>
        {referral && <BusinessReferralProgress business={{ id: profile.id, title }} progress={referral} source="account" catalog={catalog} />}
        {referral && business && <BusinessPromotionKit business={promotedBusiness({ ...profile, title })} points={referral.points} balance={balance} />}
      </CardContent>
      <CardFooter className="
        mx-[min(1.5rem,24px)] flex-col gap-2 border-t px-0 pt-4
      "
      >
        {business && <BusinessLink business={business} title={title} />}
        <OwnerCatalogButton catalog={catalog} title={title} />
        <EditProfileLink profileId={profile.id} title={title} listed={missing.length === 0 || Boolean(profile.moderation)} />
        <TrashProfileButton profileId={profile.id} title={title} />
      </CardFooter>
    </Card>
  );
}

function BusinessLink({ business, title }: { business: CatalogBusiness; title: string }) {
  return (
    <Button
      variant="outline"
      asChild
      className="h-auto min-h-11 w-full py-2 whitespace-normal"
    >
      <Link
        href={businessCanonicalPath(business)}
        aria-label={`Ver negócio: ${title}`}
      >
        Ver negócio
      </Link>
    </Button>
  );
}

function EditProfileLink({ profileId, title, listed }: {
  profileId: string;
  title: string;
  listed: boolean;
}) {
  const action = listed ? "Editar" : "Completar cadastro";
  return (
    <Button
      variant={listed ? "ghost" : "default"}
      asChild
      className="h-auto min-h-11 w-full py-2 whitespace-normal"
    >
      <Link
        href={`/minha-conta/perfis/${profileId}/editar`}
        aria-label={`${action}: ${title}`}
      >
        <Pencil aria-hidden="true" />
        {action}
      </Link>
    </Button>
  );
}
