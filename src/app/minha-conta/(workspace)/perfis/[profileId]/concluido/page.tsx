import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Button } from "@tudomacae/react-primitives/button";
import { Card, CardContent, CardHeader } from "@tudomacae/react-primitives/card";
import { Loading } from "@/components/ui/loading";
import { getAdvertiserProfile } from "@/features/advertiser-profile/actions/getAdvertiserProfile";
import { assessBusinessReferralsUseCase, assessBusinessUseCase } from "@/packages/classifieds-api";
import { businessReferralProgramVisible } from "@/integrations/advertiser-identity/businessReferralVisibility";
import { businessPointsStoreVisible } from "@/integrations/advertiser-identity/businessPointsStoreVisibility";
import { BusinessReferralProgress } from "@/features/business/BusinessReferral";
import { BusinessPromotionKit } from "@/features/business/BusinessPromotion";
import { promotedBusiness } from "@tudomacae/advertiser-identity/businessPromotion";
import { businessCanonicalPath, businessMissingRequirements } from "@tudomacae/advertiser-identity/businessPresentation";
import { SendPageLink } from "@/features/business-claim/SendPageLink";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { ownerCatalog, type OwnerCatalog } from "@/features/business-offering-catalog/ownerCatalog";
import { OwnerCatalogButton } from "@/features/business-offering-catalog/OwnerCatalogButton";
import { CompletionHeading } from "./CompletionHeading";
import { PreviewCompletion } from "./PreviewCompletion";

export const metadata: Metadata = { title: "Cadastro salvo | Tudo Macaé" };

export default function BusinessCompletionPage({
  params,
  searchParams,
}: PageProps<"/minha-conta/perfis/[profileId]/concluido">) {
  return (
    <Suspense fallback={<Loading role="status" aria-live="polite" />}>
      <BusinessCompletion params={params} searchParams={searchParams} />
    </Suspense>
  );
}

function catalogStatus({ business, missing }: Awaited<ReturnType<typeof assessBusinessUseCase>>) {
  if (business) return "Seu negócio já aparece no catálogo.";
  // Nothing is missing, so the Negócio is hidden, and the law may forbid telling its owner.
  if (missing.length === 0) return "Cadastro salvo.";
  return `Cadastro salvo, mas o negócio ainda não aparece no catálogo. Falta: ${businessMissingRequirements(missing)}.`;
}

async function BusinessCompletion({
  params,
  searchParams,
}: Pick<PageProps<"/minha-conta/perfis/[profileId]/concluido">, "params" | "searchParams">) {
  await connection();
  const { profileId } = await params;
  const { origem } = await searchParams;
  const publishedDraft = origem === "rascunho";
  const profile = await getAdvertiserProfile(profileId);
  if (!profile) notFound();

  const [readiness, referral, catalog, store] = await Promise.all([
    assessBusinessUseCase(profile),
    businessReferralProgramVisible().then(async visible => visible ? (await assessBusinessReferralsUseCase([profile]))[0] : undefined),
    ownerCatalog(profile.id),
    businessPointsStoreVisible(),
  ]);
  const promotion = <Promotion profile={profile} referral={referral} listed={Boolean(readiness.business)} catalog={catalog} store={store} />;
  // A page that did not reach the catalog says what is missing, as after the registration form.
  if (origem === "previa" && readiness.business) {
    const user = await getCurrentUser();
    return <PreviewCompletion business={readiness.business} emailConfirmed={user?.emailVerified === true}>{promotion}</PreviewCompletion>;
  }
  return (
    <main
      data-private-business-completion="true"
      className="container mx-auto px-4 py-10"
    >
      <Card className="mx-auto max-w-xl">
        <CardHeader>
          <CompletionHeading>{`Negócio salvo: ${profile.title}`}</CompletionHeading>
        </CardHeader>
        <CardContent className="space-y-6 px-[min(1.5rem,6.25vw)]">
          <p>{catalogStatus(readiness)}</p>
          {promotion}
          <div className="
            grid grid-cols-1 gap-3
            sm:grid-cols-2
          "
          >
            {readiness.business
              ? (
                  <Button asChild wrap>
                    <Link href={businessCanonicalPath(readiness.business)}>{publishedDraft ? "Ver página" : "Ver negócio"}</Link>
                  </Button>
                )
              : (
                  <Button asChild wrap>
                    <Link href={`/minha-conta/perfis/${profile.id}/editar`}>{readiness.missing.length > 0 ? "Completar cadastro" : "Editar"}</Link>
                  </Button>
                )}
            {publishedDraft && readiness.business && <SendPageLink business={{ id: profile.id, title: profile.title }} />}
            <Button asChild wrap variant="outline">
              <Link href="/minha-conta/perfis">Meus negócios</Link>
            </Button>
            <Button asChild wrap variant="outline" className="sm:col-span-2">
              <Link href="/negocios">Voltar ao catálogo</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}

/** The way to the catalog, then the referral program's part of the screen when the program is on. */
function Promotion({ profile, referral, listed, catalog, store }: {
  profile: NonNullable<Awaited<ReturnType<typeof getAdvertiserProfile>>>;
  referral: Awaited<ReturnType<typeof assessBusinessReferralsUseCase>>[number] | undefined;
  listed: boolean;
  catalog: OwnerCatalog | undefined;
  store: boolean;
}) {
  return (
    <>
      <OwnerCatalogButton catalog={catalog} title={profile.title} />
      {referral && <BusinessReferralProgress business={profile} progress={referral} source="completion" catalog={catalog} />}
      {referral && listed && <BusinessPromotionKit business={promotedBusiness(profile)} points={referral.points} balance={store ? referral.balance : undefined} />}
    </>
  );
}
