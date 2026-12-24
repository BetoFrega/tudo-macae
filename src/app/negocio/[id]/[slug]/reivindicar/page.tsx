import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { notFound, permanentRedirect } from "next/navigation";
import { connection } from "next/server";
import { isPublicAdProfileId } from "@tudomacae/ads/publicDiscovery";
import { businessCanonicalPath, businessClaimPath } from "@tudomacae/advertiser-identity/businessPresentation";
import { businessClaimPhotoVisible, businessClaimWhatsappVisible } from "@/integrations/advertiser-identity/businessClaimVisibility";
import { getBusinessUseCase } from "@/packages/classifieds-api";
import { businessClaims } from "@/packages/classifieds-api/businessClaims";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { BusinessClaimForm } from "@/features/business-claim/BusinessClaimForm";
import { ClaimedBusiness } from "@/features/business-claim/ClaimedBusiness";
import { WhatsappClaim } from "@/features/business-claim/WhatsappClaim";
import { BusinessClaimSignIn } from "@/features/business-claim/BusinessClaimSignIn";
import { businessContestOpen } from "@/features/business-claim/BusinessContestLink";
import { formatSaoPauloDate } from "@tudomacae/civil-time";
import type { BusinessPublicData } from "@tudomacae/advertiser-identity/business";
import type { OwnBusinessClaim } from "@tudomacae/advertiser-identity/businessClaim";
import { publishedWhatsappNumber, type OfferedWhatsappClaim } from "@tudomacae/advertiser-identity/businessClaimWhatsapp";

type BusinessClaimPageProps = PageProps<"/negocio/[id]/[slug]/reivindicar">;

export const metadata: Metadata = {
  title: "Assumir página de negócio | Tudo Macaé",
  robots: { index: false, follow: false },
};

/**
 * A claimable Business, or an owned one with `open` telling whether its contest is released. A closed one stops here, before the
 * redirect and any account read, unless WhatsApp may just have given it to the person who reloads.
 */
async function claimableBusiness(id: string, slug: string, whatsappVisible: Promise<boolean>) {
  if (!isPublicAdProfileId(id)) notFound();
  const business = await getBusinessUseCase({ id });
  if (!business) notFound();
  const contest = business.isClaimable !== true;
  const open = !contest || await businessContestOpen(business.id);
  if (!open && !await whatsappVisible) notFound();
  const claimPath = businessClaimPath(business);
  if (!claimPath.endsWith(`/${slug}/reivindicar`)) permanentRedirect(claimPath);
  return { business, contest, open };
}

/** What the signed-in account may see of its own claim. `transferred` also covers a reload after coming back from WhatsApp. */
async function accountClaim(business: BusinessPublicData, { contest, whatsappEnabled }: { contest: boolean; whatsappEnabled: boolean }) {
  const user = await getCurrentUser();
  const account = { signedIn: Boolean(user), emailVerified: user?.emailVerified === true };
  if (!account.emailVerified) return { ...account, owner: false, transferred: false, claim: null, whatsapp: null };
  const [own, whatsapp] = await Promise.all([
    businessClaims.readOwn(business.id),
    // A failed read leaves the reviewed request, which does not depend on WhatsApp.
    whatsappEnabled && !contest ? businessClaims.readWhatsapp(business.id).catch(() => null) : null,
  ]);
  return { ...account, owner: own.owner, transferred: whatsappEnabled && own.owner, claim: own.claim, whatsapp };
}

const publishesWhatsapp = (business: BusinessPublicData) => (business.contacts ?? []).some(contact => contact.isWhatsapp && publishedWhatsappNumber(contact.number));

export default async function BusinessClaimPage({ params }: BusinessClaimPageProps) {
  await connection();
  const { id, slug } = await params;
  const whatsappVisible = businessClaimWhatsappVisible();
  const [{ business, contest, open }, whatsappEnabled, photosEnabled] = await Promise.all([claimableBusiness(id, slug, whatsappVisible), whatsappVisible, businessClaimPhotoVisible()]);
  const { transferred, ...account } = await accountClaim(business, { contest, whatsappEnabled });
  if (!open && !transferred) notFound();
  const offersWhatsapp = whatsappEnabled && !contest;
  // Before signing in, the published contact is all that is known; after it, the account's own read decides.
  const confirmable = offersWhatsapp && publishesWhatsapp(business) && (!account.emailVerified || account.whatsapp !== null);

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
      {transferred
        ? <ClaimedBusiness business={business} Heading="h1" />
        : (
            <>
              <ClaimIntroduction title={business.title} contest={contest} photosEnabled={photosEnabled} confirmable={confirmable} />
              <section
                aria-labelledby="business-claim-request-title"
                className="mt-10 border-t border-border pt-8"
              >
                <h2
                  id="business-claim-request-title"
                  className="text-xl font-semibold"
                >
                  Seu pedido
                </h2>
                <ClaimRequest business={business} photosEnabled={photosEnabled} {...account} followed={offersWhatsapp} />
              </section>
            </>
          )}
    </main>
  );
}

/** A contest explains that the current owner keeps the page and hears of it, and that only a call to the earlier phone moves it. */
function ClaimIntroduction({ title, contest, photosEnabled, confirmable }: { title: string; contest: boolean; photosEnabled: boolean; confirmable: boolean }) {
  const reviewedProof = photosEnabled ? "Envie o CNPJ do negócio ou, se não tiver, a foto de um documento seu junto com um bilhete escrito à mão." : "Envie o CNPJ do negócio.";
  return (
    <>
      <h1 className="mt-6 text-3xl font-semibold tracking-tight">
        {contest ? "Contestar a página de" : "Assumir a página de"}
        {" "}
        {title}
      </h1>
      <p className="mt-4 text-lg/8 text-muted-foreground">
        {contest
          ? "Outra conta assumiu esta página. Se o negócio é seu, peça uma nova análise. Enquanto analisamos, a página continua como está, e quem a administra hoje recebe um aviso por e-mail."
          : "Ao assumir, você passa a manter as informações e os contatos desta página, vê quantas pessoas visitaram e procuraram o negócio e pode publicar anúncios."}
      </p>
      <h2 className="mt-8 text-xl font-semibold">Como funciona</h2>
      <ol className="mt-3 list-decimal space-y-2 pl-6">
        <li>Entre na sua conta do Tudo Macaé, com o e-mail confirmado.</li>
        {confirmable
          ? (
              <>
                <li>Envie, do WhatsApp publicado nesta página, a mensagem pronta que vamos mostrar. A página passa para a sua conta quando a mensagem chegar.</li>
                <li>Se você não usa esse WhatsApp, envie outra prova. Nossa equipe confere e avisa no e-mail da sua conta.</li>
              </>
            )
          : <li>{reviewedProof}</li>}
        {confirmable
          ? null
          : contest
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

function ClaimUnderReview({ submittedAt, followed }: { submittedAt: number; followed: boolean }) {
  return (
    <p role="status" className="mt-3 rounded-lg border border-border p-4">
      Seu pedido está em análise desde
      {" "}
      {formatSaoPauloDate(submittedAt)}
      . Vamos avisar no e-mail da sua conta.
      {followed && " Até a decisão, você ainda não pode editar a página. Para voltar a este pedido, use “Acompanhar pedido”, na página do negócio."}
    </p>
  );
}

function ClaimRejected({ reason }: { reason: string | undefined }) {
  return (
    <div className="mt-3 rounded-lg border border-border p-4">
      <p className="font-medium">Seu pedido anterior não foi aprovado.</p>
      {reason && <p className="mt-1 text-muted-foreground">{reason}</p>}
      <p className="mt-1">Você pode enviar um novo pedido.</p>
    </div>
  );
}

/** A request under review can also be confirmed by message, unless only the review can settle it. */
const canStillConfirm = (whatsapp: OfferedWhatsappClaim): whatsapp is NonNullable<OfferedWhatsappClaim> => whatsapp !== null && whatsapp.numbers.length > 0 && whatsapp.request?.status !== "suspended";

type ClaimRequestProps = {
  business: { id: string; title: string }; photosEnabled: boolean; signedIn: boolean; emailVerified: boolean; owner: boolean; claim: OwnBusinessClaim | null; whatsapp: OfferedWhatsappClaim;
  /** Whether the public page links back to a request under review. */
  followed: boolean;
};

function ClaimRequest({ business, photosEnabled, signedIn, emailVerified, owner, claim, whatsapp, followed }: ClaimRequestProps) {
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
          href={`/minha-conta/verificar-email?claim=${encodeURIComponent(business.id)}`}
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
    const notice = <ClaimUnderReview submittedAt={claim.submittedAt} followed={followed} />;
    return canStillConfirm(whatsapp) ? <WhatsappClaim business={{ id: business.id, title: business.title }} initial={whatsapp} notice={notice} /> : notice;
  }
  const reviewForm = <BusinessClaimForm businessId={business.id} operationId={crypto.randomUUID()} photosEnabled={photosEnabled} />;
  const notice = claim?.status === "rejected" ? <ClaimRejected reason={claim.reason} /> : null;
  if (whatsapp) return <WhatsappClaim business={{ id: business.id, title: business.title }} initial={whatsapp} notice={notice} reviewForm={reviewForm} />;
  return (
    <>
      {notice}
      {reviewForm}
    </>
  );
}
