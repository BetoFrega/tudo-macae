import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import type { BusinessPublicData } from "@tudomacae/advertiser-identity/business";
import { businessClaimPreviewPath } from "@tudomacae/advertiser-identity/businessPresentation";
import { formatPhoneNumber } from "@tudomacae/advertiser-identity/phonePresentation";
import { Button } from "@tudomacae/react-primitives/button";
import { Input } from "@tudomacae/react-primitives/input";
import { Label } from "@tudomacae/react-primitives/label";
import { BusinessCreationCta } from "@/features/business/BusinessCreationCta";
import { matchClaimableBusinesses } from "@/features/business-claim/matchClaimableBusinesses";
import { businessClaimPreviewVisible } from "@/integrations/advertiser-identity/businessClaimVisibility";
import { listSitemapBusinessesUseCase } from "@/packages/classifieds-api";

// The referrer policy keeps the typed name out of the Referer that result clicks send onward.
export const metadata: Metadata = {
  title: "Esta página é sua? | Tudo Macaé",
  referrer: "origin",
  robots: { index: false, follow: false },
};

const nameMaxLength = 100;

export default async function ClaimableBusinessSearchPage({ searchParams }: PageProps<"/esta-pagina-e-sua">) {
  await connection();
  if (!await businessClaimPreviewVisible()) notFound();
  const { nome } = await searchParams;
  const name = typeof nome === "string" ? nome.trim().slice(0, nameMaxLength) : "";
  return (
    <main className="
      container mx-auto max-w-2xl px-4 py-8
      sm:py-12
    "
    >
      <h1 className="text-3xl font-semibold tracking-tight">Esta página é sua?</h1>
      <p className="mt-4 text-lg/8 text-muted-foreground">
        Seu negócio pode já ter uma página no Tudo Macaé. Procure pelo nome e veja como ela está e como pode ficar.
      </p>
      <form method="get" role="search" className="ph-no-capture mt-6 space-y-2">
        <Label htmlFor="nome">Nome do negócio</Label>
        <div className="flex flex-wrap gap-2">
          <Input
            id="nome"
            name="nome"
            type="search"
            required
            maxLength={nameMaxLength}
            defaultValue={name}
            autoComplete="organization"
            className="min-h-11 min-w-0 flex-[1_1_14rem]"
          />
          <Button type="submit" className="min-h-11">Procurar</Button>
        </div>
      </form>
      {name && <SearchOutcome name={name} {...matchClaimableBusinesses(await listSitemapBusinessesUseCase(), name)} />}
    </main>
  );
}

function SearchOutcome({ name, businesses, hasMore }: { name: string; businesses: BusinessPublicData[]; hasMore: boolean }) {
  return (
    <section
      aria-labelledby="claimable-results-title"
      className="ph-no-capture mt-8"
    >
      <h2
        id="claimable-results-title"
        className="text-xl font-semibold wrap-anywhere"
      >
        {businesses.length ? "É um destes?" : `Não achamos “${name}” entre as páginas sem dono`}
      </h2>
      {businesses.length > 0 && (
        <ul className="mt-4 divide-y divide-border border-y border-border">
          {businesses.map(business => (
            <li key={business.id} className="py-3">
              <Link
                href={`${businessClaimPreviewPath(business)}?origem=claim_search`}
                className="
                  inline-flex min-h-11 items-center text-lg font-semibold
                  wrap-anywhere text-primary underline underline-offset-4
                "
              >
                {business.title}
              </Link>
              {business.contacts?.[0] && (
                <p className="text-sm text-muted-foreground">
                  {formatPhoneNumber(business.contacts[0].number)}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {hasMore && <p className="mt-4 font-medium">Há mais páginas parecidas. Se a sua não está na lista, escreva mais do nome.</p>}
      <p className="my-6 text-muted-foreground">
        {businesses.length ? "Não é nenhum destes? " : ""}
        Aqui aparecem só as páginas que ainda não têm dono. Tente outra parte do nome ou cadastre o seu negócio.
      </p>
      <BusinessCreationCta />
    </section>
  );
}
