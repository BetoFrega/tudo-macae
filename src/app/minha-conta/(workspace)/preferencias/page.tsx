import { notFound } from "next/navigation";
import { businessPointsStoreVisible } from "@/integrations/advertiser-identity/businessPointsStoreVisibility";
import { offersConsent } from "@/packages/classifieds-api/businessOfferNotices";
import { OffersConsentSwitch } from "@/features/offers-consent/OffersConsentSwitch";

export const metadata = { title: "Preferências da conta | Tudo Macaé" };

export default async function AccountPreferencesPage() {
  // With the store off, the page stays only for an account that already consented, so it can still revoke.
  const [open, { granted }] = await Promise.all([businessPointsStoreVisible(), offersConsent.mine()]);
  if (!open && !granted) notFound();
  return (
    <main className="
      container mx-auto max-w-xl px-4 py-8
      sm:py-10
    "
    >
      <h1 className="text-2xl/tight font-bold tracking-tight">Preferências da conta</h1>
      <h2 className="mt-6 mb-3 text-lg font-semibold">E-mails</h2>
      <OffersConsentSwitch granted={granted} canGrant={open} />
    </main>
  );
}
