import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { businessCreationSurface } from "@tudomacae/advertiser-identity/discovery";
import { Loading } from "@/components/ui/loading";
import { BusinessPagePreview } from "@/features/business-page-preview/BusinessPagePreview";
import { businessPagePreviewVisible } from "@/integrations/advertiser-identity/businessPagePreviewVisibility";
import { CANONICAL_APP_ORIGIN } from "../../../bin/appOrigin";

export const metadata: Metadata = {
  title: "Crie sua página | Tudo Macaé",
  robots: { index: false, follow: false },
};

export default function CreatePagePreviewPage({ searchParams }: PageProps<"/crie-sua-pagina">) {
  return (
    <main className="
      container mx-auto max-w-xl p-4
      sm:py-8
    "
    >
      <Suspense fallback={<Loading />}><Preview searchParams={searchParams} /></Suspense>
    </main>
  );
}

async function Preview({ searchParams }: Pick<PageProps<"/crie-sua-pagina">, "searchParams">) {
  await connection();
  if (!await businessPagePreviewVisible()) notFound();
  return <BusinessPagePreview origin={CANONICAL_APP_ORIGIN} surface={businessCreationSurface((await searchParams).entrada)} />;
}
