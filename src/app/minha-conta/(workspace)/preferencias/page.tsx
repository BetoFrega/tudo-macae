import { notFound, unauthorized } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Loading } from "@/components/ui/loading";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { businessPointsStoreVisible } from "@/integrations/advertiser-identity/businessPointsStoreVisibility";
import { offersConsent } from "@/packages/classifieds-api/businessOfferNotices";
import { OffersConsentSwitch } from "@/features/offers-consent/OffersConsentSwitch";

export const metadata = { title: "Preferências da conta | Tudo Macaé" };

export default function AccountPreferencesPage() {
  return (
    <main className="
      container mx-auto max-w-xl px-4 py-8
      sm:py-10
    "
    >
      <h1 className="text-2xl/tight font-bold tracking-tight wrap-break-word">Preferências da conta</h1>
      <Suspense fallback={<Loading role="status" aria-live="polite" />}>
        <OffersPreference />
      </Suspense>
    </main>
  );
}

export async function OffersPreference() {
  // The consent read needs the request's cookies, so it must not run while the route prerenders.
  await connection();
  // The consent read assumes a session; checking first answers a visitor with the sign-in page instead of a render error.
  if (!await getCurrentUser()) unauthorized();
  // With the store off, the page stays only for an account that already consented, so it can still revoke.
  const [open, { granted }] = await Promise.all([businessPointsStoreVisible(), offersConsent.mine()]);
  if (!open && !granted) notFound();
  return (
    <>
      <h2 className="mt-6 mb-3 text-lg font-semibold">E-mails</h2>
      <OffersConsentSwitch granted={granted} canGrant={open} />
    </>
  );
}
