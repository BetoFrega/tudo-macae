import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { businessCanonicalPath } from "@tudomacae/advertiser-identity/businessPresentation";
import { isModerationTargetId } from "@tudomacae/advertiser-identity/moderation";
import { Loading } from "@/components/ui/loading";
import { getAd } from "@/features/ads/actions/getAd";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { claimHref } from "@/features/content-report/claimHref";
import { ContentReportForm } from "@/features/content-report/ContentReportForm";
import { contentReportsVisible } from "@/integrations/advertiser-identity/contentReportVisibility";
import { getBusinessUseCase } from "@/packages/classifieds-api";
import { contentReports } from "@/packages/classifieds-api/contentReports";

export const metadata: Metadata = { title: "Denunciar | Tudo Macaé", robots: { index: false, follow: false } };

type ReportPageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

async function reportedContent(query: Awaited<ReportPageProps["searchParams"]>) {
  const adId = query["anuncio"];
  const businessId = query["negocio"];
  if (isModerationTargetId("ad", adId)) {
    const ad = await getAd(adId);
    if (ad) return { kind: "ad" as const, id: ad.id, title: ad.title, path: `/anuncio/${ad.id}/${ad.slug}` };
  }
  if (isModerationTargetId("business", businessId)) {
    const business = await getBusinessUseCase({ id: businessId });
    if (business) return { kind: "business" as const, id: business.id, title: business.title, path: businessCanonicalPath(business), business };
  }
  return notFound();
}

export default function ReportPage(props: ReportPageProps) {
  return <Suspense fallback={<Loading className="min-h-96" />}><ReportContent {...props} /></Suspense>;
}

async function ReportContent({ searchParams }: ReportPageProps) {
  await connection();
  if (!await contentReportsVisible()) notFound();
  const [content, user] = await Promise.all([searchParams.then(reportedContent), getCurrentUser()]);
  const [photos, claim] = await Promise.all([contentReports.listPhotos({ kind: content.kind, id: content.id }), content.business && claimHref(content.business)]);
  return (
    <main className="
      container mx-auto max-w-2xl px-4 py-8
      sm:py-12
    "
    >
      <Link
        href={content.path}
        className="
          inline-flex min-h-11 items-center gap-2 font-medium text-primary
          underline-offset-4
          hover:underline
        "
      >
        <ArrowLeft aria-hidden="true" className="size-4 shrink-0" />
        <span className="wrap-anywhere">{`Voltar para ${content.title}`}</span>
      </Link>
      <h1 className="mt-6 text-3xl font-semibold tracking-tight wrap-anywhere">
        {`Denunciar “${content.title}”`}
      </h1>
      <p className="mt-4 text-lg/8 text-muted-foreground">
        Nossa equipe analisa cada denúncia. Quem publicou o conteúdo não recebe seu nome, seu contato nem o seu texto.
      </p>
      <ContentReportForm kind={content.kind} id={content.id} account={user ? { emailVerified: user.emailVerified === true } : null} photos={photos} claimHref={claim} />
    </main>
  );
}
