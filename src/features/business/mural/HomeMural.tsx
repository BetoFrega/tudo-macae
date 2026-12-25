import { businessCanonicalPath } from "@tudomacae/advertiser-identity/businessPresentation";
import type { MuralSelection } from "@tudomacae/advertiser-identity/businessMural";
import type { Category } from "@tudomacae/categories/model";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { Loading } from "@/components/ui/loading";
import AdList from "@/features/ads/components/AdList";
import { getCategories } from "@/features/categories/actions/getCategories";
import { HomepageCategoryNav } from "@/features/navigation/HomepageCategoryNav";
import { businessClaimPreviewVisible } from "@/integrations/advertiser-identity/businessClaimVisibility";
import { businessPagePreviewVisible } from "@/integrations/advertiser-identity/businessPagePreviewVisibility";
import { getBusinessCatalogCategories } from "../getBusinessCatalogCategories";
import { resolveCatalogSelection } from "../businessCatalogSelection";
import { MuralFilters } from "./MuralFilters";
import { MuralBusinessLink } from "./MuralIntegration";
import { MuralMore } from "./MuralMore";
import { MuralResultHeading, NearbyTypeLink } from "./MuralResultHeading";
import { MuralSearch } from "./MuralSearch";
import { longerMuralHref, muralHref, readMuralSelection, readMuralSize, requestedSelection, type SearchParameters } from "./muralSelection";
import { readMural, readNearbyTypes, type MuralPlate, type MuralView } from "./readMural";
import { suggestTypes } from "./suggestTypes";
import { YourPlace, YourPlaceDraft } from "./YourPlace";

const titleId = "home-title";
const resultId = "mural-title";
const textLink = `
  inline-flex min-h-11 items-center gap-2 font-semibold text-primary
  underline-offset-4
  hover:underline
  focus-visible:outline-2 focus-visible:outline-offset-4
  focus-visible:outline-primary
`;

/** Waits for nothing, so the title and the search reach the first HTML. */
export function HomeMural({ parameters }: { parameters: SearchParameters }) {
  const { search, categoryId, subcategoryId } = requestedSelection(parameters);
  return (
    <main className="
      container mx-auto px-4 py-5
      sm:py-8
    "
    >
      <h1
        id={titleId}
        className="
          text-3xl font-bold tracking-tight text-balance
          sm:text-4xl
        "
      >
        O que você precisa em Macaé?
      </h1>
      <MuralSearch
        labelledBy={titleId}
        search={search ?? ""}
        // A nearby type answers one search; the next search starts from the whole mural.
        {...(categoryId && !subcategoryId ? { categoryId } : {})}
      />
      <div className="mt-3">
        <YourPlaceDraft>
          <Suspense fallback={<Loading className="min-h-dvh" />}>
            <Mural parameters={parameters} />
          </Suspense>
        </YourPlaceDraft>
      </div>
      <PageBenefits />
      {/* The classifieds links of the menu end here, and "Todas as categorias" promises the complete list. */}
      <section
        id="classificados"
        aria-labelledby="home-ads"
        className="mt-12 scroll-mt-24"
      >
        <h2 id="home-ads" className="mb-5 text-xl font-semibold">Anúncios publicados</h2>
        <Suspense fallback={<Loading />}>
          <div className="mb-7"><ClassifiedsCategories /></div>
        </Suspense>
        <Suspense fallback={<Loading />}>
          <AdList />
        </Suspense>
      </section>
    </main>
  );
}

async function ClassifiedsCategories() {
  return <HomepageCategoryNav categories={await getCategories()} />;
}

async function Mural({ parameters }: { parameters: SearchParameters }) {
  const categories = await getCategories();
  const selection = readMuralSelection(parameters, categories);
  const size = readMuralSize(parameters);
  const [filters, view] = await Promise.all([
    getBusinessCatalogCategories(categories),
    readMural(selection, parameters),
  ]);
  const heading = resultHeading(view.total, selection, categories);
  return (
    <>
      <MuralFilters categories={filters.map(({ id, name }) => ({ id, name }))} selection={selection} />
      <section aria-labelledby={resultId} className="mt-3">
        <MuralResultHeading
          id={resultId}
          resultKey={muralHref(selection)}
          search={selection.search}
          heading={heading}
          announcement={view.total > 0 ? heading : "Nenhum negócio encontrado. Veja tipos próximos."}
        />
        {view.total > 0
          ? <MuralPlates view={view} selection={selection} size={size} />
          : <NoResults selection={selection} />}
      </section>
    </>
  );
}

function resultHeading(total: number, selection: MuralSelection, categories: Category[]) {
  const { category, subcategory } = resolveCatalogSelection(categories, selection.categoryId, selection.subcategoryId);
  const type = subcategory ?? category;
  const count = total === 0 ? "Nenhum negócio" : `${total.toLocaleString("pt-BR")} ${total === 1 ? "negócio" : "negócios"}`;
  if (!selection.search && !type) return `${count} de Macaé`;
  return [count, ...(selection.search ? [`para “${selection.search}”`] : []), ...(type ? [`em ${type.name}`] : [])].join(" ");
}

function CatalogLink() {
  return (
    <Link href="/negocios?origem=home" className={textLink}>
      Ver o catálogo inteiro
      <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
    </Link>
  );
}

function MuralPlates({ view: { total, day, plates }, selection, size }: { view: MuralView; selection: MuralSelection; size: number }) {
  return (
    <>
      <ul className="
        mt-4 grid gap-3
        sm:grid-cols-2 sm:gap-4
        lg:grid-cols-3
      "
      >
        {plates.slice(0, 2).map((plate, index) => <Plate key={plate.id} plate={plate} position={index} />)}
        <li key="your-place" className="sm:row-span-2"><YourPlace pagePreview={businessPagePreviewVisible()} /></li>
        {plates.slice(2).map((plate, index) => <Plate key={plate.id} plate={plate} position={index + 2} />)}
      </ul>
      {/* Below the plates, so that one still fits above the fold with enlarged text. */}
      <p className="mt-4 text-sm text-muted-foreground">
        A ordem muda todo dia. Aparece primeiro quem atende pelo WhatsApp, e ninguém paga para aparecer.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2">
        <MuralMore
          href={plates.length < total ? longerMuralHref(selection, size, day) : undefined}
          shown={plates.length}
          search={selection.search}
        />
        <CatalogLink />
      </div>
    </>
  );
}

function Plate({ plate, position }: { plate: MuralPlate; position: number }) {
  return (
    <li
      data-mural-plate={position}
      className="
        relative flex flex-col rounded-xl border border-t-4 border-border
        border-t-primary bg-card p-4 wrap-anywhere
        focus-within:border-primary
        hover:border-primary
      "
    >
      <h3 className="order-2 mt-1 text-xl/tight font-bold tracking-tight">
        <MuralBusinessLink
          href={businessCanonicalPath(plate)}
          businessId={plate.id}
          {...(plate.type ? { categoryId: plate.type.categoryId, subcategoryId: plate.type.subcategoryId } : {})}
          className="
            after:absolute after:inset-0 after:rounded-xl
            focus-visible:outline-none
            focus-visible:after:outline-2 focus-visible:after:outline-offset-2
            focus-visible:after:outline-primary
          "
        >
          {plate.title}
        </MuralBusinessLink>
      </h3>
      {plate.type && <p className="order-1 text-sm font-medium text-primary">{plate.type.name}</p>}
      {plate.line && (
        <p className="order-3 mt-1 line-clamp-1 text-sm text-muted-foreground">
          {plate.line}
        </p>
      )}
    </li>
  );
}

function NoResults({ selection }: { selection: MuralSelection }) {
  return (
    <>
      {/* The count, its announcement and the form do not wait for the suggested types. */}
      <Suspense fallback={<Loading />}><NearbyTypes selection={selection} /></Suspense>
      <p className="mt-3"><CatalogLink /></p>
      <div className="mt-6 max-w-md"><YourPlace pagePreview={businessPagePreviewVisible()} /></div>
    </>
  );
}

async function NearbyTypes({ selection }: { selection: MuralSelection }) {
  const types = await readNearbyTypes(selection, selection.search ? await suggestTypes(selection.search) : []);
  if (types.length === 0) return null;
  return (
    <>
      <h3 className="mt-4 font-semibold">Tipos próximos</h3>
      <ul className="
        mt-2 grid gap-3
        sm:grid-cols-2
      "
      >
        {types.map(type => (
          <li key={`${type.categoryId}:${type.subcategoryId}`}><NearbyTypeLink type={type} search={selection.search} /></li>
        ))}
      </ul>
    </>
  );
}

const benefits = [
  ["Um link só seu", "Mande no WhatsApp ou ponha na bio: nome, contato e o que você faz, tudo em uma página."],
  ["O cliente fala direto com você", "Ele toca no seu contato e a conversa é entre vocês, sem intermediário."],
  ["Quem procura acha você", "Sua página aparece no mural, no catálogo e na busca do Tudo Macaé."],
] as const;

const claimLabel = "Seu negócio já está aqui? Assuma a página";
const businessSearchPath = "/busca?tipo=negocios";

function ClaimLink({ href }: { href: string }) {
  return (
    <Link href={href} className={textLink}>
      {claimLabel}
      <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
    </Link>
  );
}

/** "Esta página é sua?" answers 404 while its own release is off. */
async function ReleasedClaimLink() {
  return <ClaimLink href={await businessClaimPreviewVisible() ? "/esta-pagina-e-sua" : businessSearchPath} />;
}

function PageBenefits() {
  return (
    <section
      aria-labelledby="home-benefits"
      className="
        mt-12 rounded-2xl bg-muted/60 p-5 wrap-anywhere
        sm:p-7
      "
    >
      <h2 id="home-benefits" className="text-xl font-semibold">O que você ganha com a página</h2>
      <ul className="
        mt-4 grid gap-5
        md:grid-cols-3
      "
      >
        {benefits.map(([title, text]) => (
          <li key={title}>
            <h3 className="font-semibold">{title}</h3>
            <p className="mt-1 text-sm/6 text-muted-foreground">{text}</p>
          </li>
        ))}
      </ul>
      <p className="mt-4">
        <Suspense fallback={(
          <span className="inline-flex min-h-11 items-center font-semibold">
            {claimLabel}
          </span>
        )}
        >
          <ReleasedClaimLink />
        </Suspense>
      </p>
    </section>
  );
}
