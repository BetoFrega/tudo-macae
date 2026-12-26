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
import { BusinessReferralProgress } from "@/features/business/BusinessReferral";
import { BusinessPromotionKit } from "@/features/business/BusinessPromotion";
import { promotedBusiness } from "@tudomacae/advertiser-identity/businessPromotion";
import { businessCanonicalPath, businessMissingRequirements } from "@tudomacae/advertiser-identity/businessPresentation";
import { SendPageLink } from "@/features/business-claim/SendPageLink";
import { CompletionHeading } from "./CompletionHeading";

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
  const publishedDraft = (await searchParams).origem === "rascunho";
  const profile = await getAdvertiserProfile(profileId);
  if (!profile) notFound();

  const [readiness, referral] = await Promise.all([
    assessBusinessUseCase(profile),
    businessReferralProgramVisible().then(async visible => visible ? (await assessBusinessReferralsUseCase([profile]))[0] : undefined),
  ]);
  return (
    <main
      data-private-business-completion="true"
      className="container mx-auto px-4 py-10"
    >
      <Card className="mx-auto max-w-xl">
        <CardHeader>
          <CompletionHeading title={profile.title} />
        </CardHeader>
        <CardContent className="space-y-6 px-[min(1.5rem,6.25vw)]">
          <p>{catalogStatus(readiness)}</p>
          {referral && <BusinessReferralProgress business={profile} progress={referral} source="completion" />}
          {referral && readiness.business && <BusinessPromotionKit business={promotedBusiness(profile)} points={referral.points} />}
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
