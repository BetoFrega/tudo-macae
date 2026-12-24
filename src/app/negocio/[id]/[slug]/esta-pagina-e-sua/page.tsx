import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { connection } from "next/server";
import { isPublicAdProfileId } from "@tudomacae/ads/publicDiscovery";
import { normalizeBusinessAnalyticsSource } from "@tudomacae/advertiser-identity/businessAnalytics";
import { businessCanonicalPath, businessClaimPath, businessClaimPreviewPath } from "@tudomacae/advertiser-identity/businessPresentation";
import { resolveBusinessActivities } from "@tudomacae/advertiser-identity/resolveBusinessActivities";
import { BusinessClaimPreview } from "@/features/business-claim/BusinessClaimPreview";
import { getCategories } from "@/features/categories/actions/getCategories";
import { businessClaimPhotoVisible, businessClaimPreviewVisible } from "@/integrations/advertiser-identity/businessClaimVisibility";
import { getBusinessUseCase } from "@/packages/classifieds-api";
import { CANONICAL_APP_ORIGIN } from "../../../../../../bin/appOrigin";

type ClaimPreviewPageProps = PageProps<"/negocio/[id]/[slug]/esta-pagina-e-sua">;

export const metadata: Metadata = {
  title: "Esta página é sua? | Tudo Macaé",
  robots: { index: false, follow: false },
};

const linkClassName = "font-medium text-primary underline underline-offset-4";

export default async function BusinessClaimPreviewPage({ params, searchParams }: ClaimPreviewPageProps) {
  await connection();
  const { id, slug } = await params;
  if (!isPublicAdProfileId(id)) notFound();
  const business = await getBusinessUseCase({ id });
  if (business?.isClaimable !== true) notFound();
  if (!await businessClaimPreviewVisible()) redirect(businessClaimPath(business));
  const previewPath = businessClaimPreviewPath(business);
  if (!previewPath.endsWith(`/${slug}/esta-pagina-e-sua`)) permanentRedirect(previewPath);
  const [categories, photosEnabled, { origem }] = await Promise.all([getCategories(), businessClaimPhotoVisible(), searchParams]);

  return (
    <main className="
      container mx-auto max-w-4xl px-4 py-8
      sm:py-12
    "
    >
      <Link
        href={businessCanonicalPath(business)}
        className="
          inline-flex min-h-11 items-center gap-2 font-medium text-primary
          underline-offset-4
          hover:underline
        "
      >
        <ArrowLeft aria-hidden="true" className="size-4 shrink-0" />
        Voltar para
        {" "}
        {business.title}
      </Link>
      <h1 className="mt-6 text-3xl font-semibold tracking-tight">Esta página é sua?</h1>
      <p className="mt-4 text-lg/8 text-muted-foreground">
        Veja como ela está hoje e como pode ficar. O que você preencher aqui não muda a página de hoje: fica guardado neste aparelho para você publicar quando o pedido for aprovado.
      </p>
      <BusinessClaimPreview
        business={{ ...business, contacts: business.contacts ?? [] }}
        activities={resolveBusinessActivities(business.activityAreas, categories)}
        origin={CANONICAL_APP_ORIGIN}
        source={normalizeBusinessAnalyticsSource(typeof origem === "string" ? origem : undefined)}
      >
        <BeforeTheClaim photosEnabled={photosEnabled} />
      </BusinessClaimPreview>
      <p className="mt-6">
        <Link
          href="/esta-pagina-e-sua"
          className={`
            inline-flex min-h-11 items-center
            ${linkClassName}
          `}
        >
          Não é este negócio? Procurar o meu
        </Link>
      </p>
    </main>
  );
}

function BeforeTheClaim({ photosEnabled }: { photosEnabled: boolean }) {
  return (
    <section
      aria-labelledby="before-the-claim-title"
      className="mt-10 border-t border-border pt-8"
    >
      <h2 id="before-the-claim-title" className="text-xl font-semibold">Antes de pedir</h2>
      <ul className="mt-3 max-w-[70ch] list-disc space-y-3 pl-6">
        <li>Assumir é grátis.</li>
        <li>
          {photosEnabled
            ? "Você comprova que o negócio é seu com o CNPJ ou, se não tiver, com a foto de um documento seu que mostre o nome ou o telefone do negócio, junto com um bilhete escrito à mão."
            : "Você comprova que o negócio é seu com o CNPJ."}
        </li>
        <li>As informações da página de hoje vieram de fontes públicas.</li>
        <li>
          Quem responde pelo Tudo Macaé é Roberto Ritzmann Frega. Para pedir a correção ou a retirada da página, escreva para
          {" "}
          <a
            href="mailto:privacidade@tudomacae.com.br"
            className={`
              wrap-anywhere
              ${linkClassName}
            `}
          >
            privacidade@tudomacae.com.br
          </a>
          . Saiba mais na
          {" "}
          <Link href="/politica-de-privacidade" className={linkClassName}>Política de Privacidade</Link>
          .
        </li>
      </ul>
    </section>
  );
}
