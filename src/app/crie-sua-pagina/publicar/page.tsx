import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { businessCreationSurface, businessPagePreviewPath } from "@tudomacae/advertiser-identity/discovery";
import { Loading } from "@/components/ui/loading";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { PublishNewPage } from "@/features/business-page-preview/PublishNewPage";
import { getCategoriesLive } from "@/features/categories/actions/getCategories";
import { businessPagePreviewVisible } from "@/integrations/advertiser-identity/businessPagePreviewVisibility";
import { businessTypeRequestVisible } from "@/integrations/advertiser-identity/businessTypeRequestVisibility";

export const metadata: Metadata = {
  title: "Publicar sua página | Tudo Macaé",
  robots: { index: false, follow: false },
};

export default function PublishNewPagePage({ searchParams }: PageProps<"/crie-sua-pagina/publicar">) {
  return (
    <main className="container mx-auto max-w-xl px-4 py-8">
      <Suspense fallback={<Loading />}><Publication searchParams={searchParams} /></Suspense>
    </main>
  );
}

async function Publication({ searchParams }: Pick<PageProps<"/crie-sua-pagina/publicar">, "searchParams">) {
  await connection();
  if (!await businessPagePreviewVisible()) notFound();
  const { entrada, rascunho } = await searchParams;
  const surface = businessCreationSurface(entrada);
  // The draft stays in the browser, so whoever lost the session goes on from the page they made.
  if (!await getCurrentUser()) redirect(businessPagePreviewPath(surface));
  return <PublishNewPage categories={await getCategoriesLive()} surface={surface} chosenDraftId={typeof rascunho === "string" ? rascunho : undefined} canRequestType={await businessTypeRequestVisible()} />;
}
