import { ArrowUpRight } from "lucide-react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { Loading } from "@/components/ui/loading";
import AdList from "@/features/ads/components/AdList";
import { getCategories } from "@/features/categories/actions/getCategories";
import { businessPagePreviewVisible } from "@/integrations/advertiser-identity/businessPagePreviewVisibility";
import { BusinessCreationButton } from "@/features/business/BusinessCreationCta";
import { SiteSearchForm } from "@/components/site-search/SiteSearchForm";
import { HomeMural } from "@/features/business/mural/HomeMural";
import { homeMuralHeader } from "@/integrations/advertiser-identity/homeMuralVisibility";
import { HomepageCategoryNav } from "@/features/navigation/HomepageCategoryNav";

import { siteSearchResultTypeMeta } from "@tudomacae/site-search/search";

export const metadata: Metadata = {
  other: siteSearchResultTypeMeta("page"),
  // The mural's searches and filters are views of this page.
  alternates: { canonical: "/" },
};

export default async function Home({ searchParams }: PageProps<"/">) {
  const released = (await headers()).get(homeMuralHeader) === "on";
  if (released) return <HomeMural parameters={await searchParams} />;
  return <CategoryHome />;
}

function CategoryHome() {
  return (
    <main className="
      container mx-auto px-4 py-8
      sm:py-10
    "
    >
      <section
        id="classificados"
        aria-labelledby="home-discovery"
        className="
          border-t border-foreground/20 py-8
          sm:py-10
        "
      >
        <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
          <div className="wrap-anywhere">
            <h1
              id="home-discovery"
              className="
                text-3xl font-bold tracking-tight
                sm:text-4xl
              "
            >
              Encontre em Macaé
            </h1>
            <p className="mt-2 max-w-2xl text-base/7 text-muted-foreground">
              Busque pelo nome ou escolha uma categoria para conhecer negócios locais e ver anúncios publicados agora.
            </p>
          </div>
          <Link
            href="/negocios?origem=home"
            className="
              inline-flex min-h-11 items-center gap-2 font-semibold text-primary
              underline-offset-4
              hover:underline
            "
          >
            Ver catálogo de negócios
            <ArrowUpRight aria-hidden="true" className="size-4" />
          </Link>
        </div>
        <SiteSearchForm surface="home" className="mb-7 max-w-2xl" />
        <div className="
          rounded-2xl bg-muted/60 p-5
          sm:p-7
        "
        >
          <Suspense fallback={<p role="status">Carregando categorias…</p>}>
            <HomeCategories />
          </Suspense>
        </div>

        <div className="
          mt-8 grid items-start gap-8
          lg:grid-cols-12 lg:gap-10
        "
        >
          <HomePublishingCta />
          <div className="
            min-w-0
            lg:col-span-8
          "
          >
            <h2 className="mb-5 text-xl font-semibold">Anúncios recentes</h2>
            <div className="[&>div]:lg:grid-cols-2">
              <Suspense fallback={<Loading />}>
                <AdList />
              </Suspense>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}

async function HomeCategories() {
  return <HomepageCategoryNav categories={await getCategories()} />;
}

function HomePublishingCta() {
  return (
    <aside
      className="
        min-w-0 rounded-xl bg-highlight-soft p-6 wrap-anywhere
        text-highlight-foreground
        lg:order-2 lg:col-span-4 lg:mt-11
      "
      data-homepage-publish-cta
    >
      <h2
        data-homepage-publish-cta-title
        className="max-w-xs text-2xl font-semibold tracking-tight"
      >
        Seu negócio pode aparecer aqui.
      </h2>
      <p
        data-homepage-publish-cta-description
        className="mt-3 max-w-sm text-base"
      >
        Trabalha por conta própria? Você também pode aparecer aqui.
      </p>
      <div className="mt-6 flex flex-col items-start gap-3">
        <BusinessCreationButton sourceSurface="home" pagePreview={businessPagePreviewVisible()} />
        <Link
          href="/publicar"
          className="
            inline-flex min-h-11 items-center font-semibold underline
            underline-offset-4
            focus-visible:outline-2 focus-visible:outline-offset-4
          "
        >
          Anunciar grátis
        </Link>
      </div>
    </aside>
  );
}
