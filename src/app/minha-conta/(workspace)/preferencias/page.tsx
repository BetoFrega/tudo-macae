import { notFound } from "next/navigation";
import { businessPointsStoreVisible } from "@/integrations/advertiser-identity/businessPointsStoreVisibility";
import { offersConsent } from "@/packages/classifieds-api/businessOfferNotices";
import { OffersConsentSwitch } from "@/features/offers-consent/OffersConsentSwitch";

export const metadata = { title: "Preferências da conta | Tudo Macaé" };

export default async function AccountPreferencesPage() {
  if (!await businessPointsStoreVisible()) notFound();
  const { granted } = await offersConsent.mine();
  return (
    <main className="
      container mx-auto max-w-xl px-4 py-8
      sm:py-10
    "
    >
      <h1 className="text-2xl/tight font-bold tracking-tight">Preferências da conta</h1>
      <h2 className="mt-6 mb-3 text-lg font-semibold">E-mails</h2>
      <OffersConsentSwitch granted={granted} />
    </main>
  );
}
