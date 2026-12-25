import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { notFound, permanentRedirect } from "next/navigation";
import { connection } from "next/server";
import { isPublicAdProfileId } from "@tudomacae/ads/publicDiscovery";
import { businessCanonicalPath, businessClaimPath } from "@tudomacae/advertiser-identity/businessPresentation";
import { businessClaimPhotoVisible } from "@/integrations/advertiser-identity/businessClaimVisibility";
import { getBusinessUseCase } from "@/packages/classifieds-api";
import { businessClaims } from "@/packages/classifieds-api/businessClaims";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { BusinessClaimForm } from "@/features/business-claim/BusinessClaimForm";
import { BusinessClaimSignIn } from "@/features/business-claim/BusinessClaimSignIn";
import { KeptDraftNote, RefusedRequestDraft } from "@/features/business-claim/KeptDraftNote";
import { businessContestOpen } from "@/features/business-claim/BusinessContestLink";
import { formatSaoPauloDate } from "@tudomacae/civil-time";
import type { OwnBusinessClaim } from "@tudomacae/advertiser-identity/businessClaim";

type BusinessClaimPageProps = PageProps<"/negocio/[id]/[slug]/reivindicar">;

export const metadata: Metadata = {
  title: "Assumir página de negócio | Tudo Macaé",
  robots: { index: false, follow: false },
};

/** The claim of a claimable Business, or a released contest of one a claim transferred; any other request is not found. */
async function claimableBusiness(id: string, slug: string) {
  if (!isPublicAdProfileId(id)) notFound();
  const business = await getBusinessUseCase({ id });
  if (!business) notFound();
  const contest = business.isClaimable !== true;
  if (contest && !await businessContestOpen(business.id)) notFound();
  const claimPath = businessClaimPath(business);
  if (!claimPath.endsWith(`/${slug}/reivindicar`)) permanentRedirect(claimPath);
  return { business, contest };
}

export default async function BusinessClaimPage({ params }: BusinessClaimPageProps) {
  await connection();
  const { id, slug } = await params;
  const { business, contest } = await claimableBusiness(id, slug);
  const user = await getCurrentUser();
  const [own, photosEnabled] = await Promise.all([user?.emailVerified ? businessClaims.readOwn(business.id) : null, businessClaimPhotoVisible()]);

  return (
    <main className="
      container mx-auto max-w-2xl px-4 py-8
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
        <ArrowLeft aria-hidden="true" className="size-4" />
        Voltar para
        {" "}
        {business.title}
      </Link>
      <ClaimIntroduction title={business.title} contest={contest} photosEnabled={photosEnabled} />
      <section
        aria-labelledby="business-claim-request-title"
        className="mt-10 border-t border-border pt-8"
      >
        <h2 id="business-claim-request-title" className="text-xl font-semibold">Seu pedido</h2>
        <ClaimRequest businessId={business.id} photosEnabled={photosEnabled} signedIn={Boolean(user)} emailVerified={user?.emailVerified === true} owner={own?.owner === true} claim={own?.claim ?? null} />
      </section>
    </main>
  );
}

/** A contest explains that the current owner keeps the page and hears of it, and that only a call to the earlier phone moves it. */
function ClaimIntroduction({ title, contest, photosEnabled }: { title: string; contest: boolean; photosEnabled: boolean }) {
  return (
    <>
      <h1 className="mt-6 text-3xl font-semibold tracking-tight">
        {contest ? "Contestar a página de" : "Assumir a página de"}
        {" "}
        {title}
      </h1>
      <p className="mt-4 text-lg/8 text-muted-foreground">
        {contest
          ? "Outra conta assumiu esta página depois de um pedido aprovado pela nossa equipe. Se o negócio é seu, peça uma nova análise. Enquanto analisamos, a página continua como está, e quem a administra hoje recebe um aviso por e-mail."
          : "Ao assumir, você passa a manter as informações e os contatos desta página, vê quantas pessoas visitaram e procuraram o negócio e pode publicar anúncios."}
      </p>
      <h2 className="mt-8 text-xl font-semibold">Como funciona</h2>
      <ol className="mt-3 list-decimal space-y-2 pl-6">
        <li>Entre na sua conta do Tudo Macaé, com o e-mail confirmado.</li>
        <li>{photosEnabled ? "Envie o CNPJ do negócio ou, se não tiver, a foto de um documento seu junto com um bilhete escrito à mão." : "Envie o CNPJ do negócio."}</li>
        {contest
          ? (
              <>
                <li>Nossa equipe liga para o telefone que o negócio publicava antes de a página ser assumida. A página só muda de conta se essa ligação confirmar que o negócio é seu.</li>
                <li>Confirmado, a página e os anúncios dela passam para a sua conta.</li>
              </>
            )
          : (
              <>
                <li>Nossa equipe confere o pedido, por exemplo ligando para o telefone publicado nesta página.</li>
                <li>Aprovado o pedido, a página passa a ser administrada pela sua conta.</li>
              </>
            )}
      </ol>
    </>
  );
}

function ClaimRequest({ businessId, photosEnabled, signedIn, emailVerified, owner, claim }: { businessId: string; photosEnabled: boolean; signedIn: boolean; emailVerified: boolean; owner: boolean; claim: OwnBusinessClaim | null }) {
  if (!signedIn) {
    return (
      <>
        <p className="mt-3">Para pedir esta página, entre na sua conta ou crie uma.</p>
        <BusinessClaimSignIn />
      </>
    );
  }
  if (!emailVerified) {
    return (
      <div className="mt-3 space-y-3">
        <p>Falta confirmar o e-mail da sua conta. Abra o link que enviamos para ele e, depois de confirmar, volte a esta página para enviar o pedido. Se não encontrar a mensagem, peça um novo link.</p>
        <Link
          href={`/minha-conta/verificar-email?claim=${encodeURIComponent(businessId)}`}
          className="
            inline-flex min-h-11 items-center font-medium text-primary underline
            underline-offset-4
          "
        >
          Enviar um novo link ou corrigir o e-mail
        </Link>
      </div>
    );
  }
  if (owner) return <p role="status" className="mt-3">Esta página já é administrada pela sua conta.</p>;
  if (claim?.status === "pending") {
    return (
      <p role="status" className="mt-3 rounded-lg border border-border p-4">
        Seu pedido está em análise desde
        {" "}
        {formatSaoPauloDate(claim.submittedAt)}
        . Vamos avisar no e-mail da sua conta.
        {claim.operationId && <KeptDraftNote businessId={businessId} request={claim.operationId} />}
      </p>
    );
  }
  return (
    <>
      {claim?.status === "rejected" && (
        <div className="mt-3 rounded-lg border border-border p-4">
          <p className="font-medium">Seu pedido anterior não foi aprovado.</p>
          {claim.reason && <p className="mt-1 text-muted-foreground">{claim.reason}</p>}
          <p className="mt-1">Você pode enviar um novo pedido.</p>
          <RefusedRequestDraft businessId={businessId} request={claim.operationId} />
        </div>
      )}
      <BusinessClaimForm businessId={businessId} operationId={crypto.randomUUID()} photosEnabled={photosEnabled} />
    </>
  );
}
