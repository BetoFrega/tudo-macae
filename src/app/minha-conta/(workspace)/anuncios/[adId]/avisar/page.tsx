import Link from "next/link";
import { notFound } from "next/navigation";
import { AdvertiserProfileAccessError } from "@tudomacae/advertiser-identity/advertiserProfiles";
import { ClassifiedsRequestError } from "@tudomacae/classifieds-client/protocol";
import { businessPointsStoreVisible } from "@/integrations/advertiser-identity/businessPointsStoreVisibility";
import { businessOfferNotices } from "@/packages/classifieds-api/businessOfferNotices";
import { OfferNoticePanel } from "@/features/business-offer-notice/OfferNoticePanel";

export const metadata = { title: "Avisar quem favoritou | Tudo Macaé", robots: { index: false, follow: false } };

/** The Worker answers only for a published Ad whose Business the signed-in account owns; anything else is not found here. */
async function quoteOrNotFound(adId: string) {
  try {
    return await businessOfferNotices.quote(adId);
  }
  catch (error) {
    if (error instanceof AdvertiserProfileAccessError) notFound();
    if (error instanceof ClassifiedsRequestError && error.code === "forbidden") notFound();
    throw error;
  }
}

export default async function OfferNoticePage({ params }: PageProps<"/minha-conta/anuncios/[adId]/avisar">) {
  if (!await businessPointsStoreVisible()) notFound();
  const quote = await quoteOrNotFound((await params).adId);
  return (
    <main className="
      container mx-auto max-w-xl px-4 py-8
      sm:py-10
    "
    >
      <Link
        href="/minha-conta/anuncios"
        className="
          inline-flex min-h-11 items-center text-sm text-primary underline
          underline-offset-4
        "
      >
        Meus anúncios
      </Link>
      <h1 className="mt-2 text-2xl/tight font-bold tracking-tight">Avisar quem favoritou</h1>
      <p className="mt-2 mb-6 wrap-anywhere text-muted-foreground">
        {`Mande um e-mail para quem favoritou ${quote.businessTitle} contando do anúncio “${quote.adTitle}”.`}
      </p>
      <OfferNoticePanel quote={quote} />
    </main>
  );
}
