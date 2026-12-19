import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Button } from "@tudomacae/react-primitives/button";
import { Loading } from "@/components/ui/loading";
import { getAdvertiserProfile } from "@/features/advertiser-profile/actions/getAdvertiserProfile";
import { listAdsByProfilePage } from "@/features/ads/actions/listAdsByProfile";
import { BusinessPrintMaterials } from "@/features/business/BusinessPromotion";
import { businessReferralProgramVisible } from "@/integrations/advertiser-identity/businessReferralVisibility";
import { assessBusinessReferralsUseCase, assessBusinessUseCase } from "@/packages/classifieds-api";
import { offeringCatalog } from "@/packages/classifieds-api/offerings";
import { promotedBusiness, promotionMaterials, promotionMaterialUnlocked } from "@tudomacae/advertiser-identity/businessPromotion";
import { offeringPriceLabel } from "@tudomacae/advertiser-identity/offeringPresentation";

export const metadata = { title: "Etiquetas e cardápio", robots: { index: false } };

export default function BusinessPromotionPage({ params }: PageProps<"/minha-conta/perfis/[profileId]/divulgacao">) {
  return (
    <main className="container mx-auto max-w-4xl px-4 py-8">
      <Suspense fallback={<Loading role="status" aria-live="polite" />}>
        <BusinessPromotion params={params} />
      </Suspense>
    </main>
  );
}

/** Offering catalog items with prices when the Business keeps one; otherwise its published Ad titles. */
async function menuItems(profileId: string) {
  const catalog = await offeringCatalog.readPublic(profileId).catch(() => null);
  if (catalog?.items.length) return catalog.items.map(item => ({ name: item.name, price: offeringPriceLabel(item.price) }));
  const ads = await listAdsByProfilePage(profileId).catch(() => ({ items: [] as { title: string }[] }));
  return ads.items.map(ad => ({ name: ad.title }));
}

async function BusinessPromotion({ params }: Pick<PageProps<"/minha-conta/perfis/[profileId]/divulgacao">, "params">) {
  await connection();
  const { profileId } = await params;
  const [profile, visible] = await Promise.all([getAdvertiserProfile(profileId), businessReferralProgramVisible()]);
  if (!profile || !visible) notFound();
  const [readiness, [referral]] = await Promise.all([assessBusinessUseCase(profile), assessBusinessReferralsUseCase([profile])]);
  const points = referral?.points ?? 0;
  const required = promotionMaterials.find(material => material.key === "print")!.points;

  let blocker: string | null = null;
  if (!readiness.business) blocker = "As etiquetas levam à página do seu negócio, que ainda não aparece no catálogo. Complete o cadastro primeiro.";
  else if (!promotionMaterialUnlocked("print", points)) blocker = `As etiquetas e o cardápio liberam com ${required} pontos. Você tem ${points}. Cada negócio que você convidar vale 10 pontos.`;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight text-balance">{`Etiquetas e cardápio de ${profile.title}`}</h1>
      {blocker
        ? (
            <div className="space-y-4">
              <p className="text-sm/relaxed">{blocker}</p>
              <Button asChild variant="outline" className="min-h-11">
                <Link href="/minha-conta/perfis">Meus negócios</Link>
              </Button>
            </div>
          )
        : <BusinessPrintMaterials business={promotedBusiness(profile)} items={await menuItems(profile.id)} />}
    </div>
  );
}
