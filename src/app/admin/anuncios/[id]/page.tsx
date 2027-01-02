import type { Metadata } from "next";
import Link from "next/link";
import { notFound, unauthorized } from "next/navigation";
import { connection } from "next/server";
import type { AdvertiserProfileData } from "@tudomacae/advertiser-identity/model";
import type { AdData } from "@tudomacae/ads/types";
import { AdOperationError } from "@tudomacae/ads/operationError";
import { formatSaoPauloDate } from "@tudomacae/civil-time";
import { Button } from "@tudomacae/react-primitives/button";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { DeleteAdButton } from "@/features/ads/components/DeleteAdButton";
import { WithheldPhotos } from "@/features/content-report/WithheldPhotos";
import { ModerationPanel } from "@/features/moderation/ModerationPanel";
import { contentModerationVisible } from "@/integrations/advertiser-identity/contentModerationVisibility";
import { verifyAdOwnershipUseCase } from "@/integrations/ads/use-cases/verifyAdOwnershipUseCase";
import { getAdvertiserProfileUseCase } from "@/packages/classifieds-api";
import { contentReports } from "@/packages/classifieds-api/contentReports";

export const metadata: Metadata = { title: "Moderar anúncio | Tudo Macaé" };

/** The admin layout already refuses non-administrators; the Worker rechecks the role on every call. */
export default async function AdminAdPage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const [{ id }, user, canHide] = await Promise.all([params, getCurrentUser(), contentModerationVisible()]);
  if (!user) return unauthorized();
  const withheld = await contentReports.listWithheld({ kind: "ad", id });
  const ad = await verifyAdOwnershipUseCase({ id, userId: user.uid, isAdmin: user.isAdmin }).catch((error: unknown) => {
    if (error instanceof AdOperationError && error.code === "not-found") return null;
    throw error;
  });
  if (!ad) notFound();
  const profile = ad.advertiserProfileId ? await getAdvertiserProfileUseCase({ id: ad.advertiserProfileId }) : null;
  const ownerId = ad.advertiserProfileId ? profile?.userId : ad.userId;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-bold wrap-anywhere">{ad.title}</h2>
        <Button variant="outline" asChild><Link href="/admin/anuncios">Voltar</Link></Button>
      </div>
      <AdDetails ad={ad} profile={profile} />
      <ModerationPanel kind="ad" id={ad.id} moderation={ad.moderation} canHide={canHide} hasOwner={Boolean(ownerId)} businessModeration={profile?.moderation} />
      <WithheldPhotos kind="ad" id={ad.id} photos={withheld} />
    </div>
  );
}

function AdDetails({ ad, profile }: { ad: AdData; profile: AdvertiserProfileData | null }) {
  const isPublic = ad.status === "active" && !ad.moderation && !ad.businessHidden;
  return (
    <>
      <dl className="
        grid gap-x-4 gap-y-1
        sm:grid-cols-[auto_1fr]
      "
      >
        <dt className="font-medium">Perfil</dt>
        <dd>
          {profile
            ? (
                <Link
                  href={`/admin/perfis/${profile.id}`}
                  className="
                    wrap-anywhere text-primary underline underline-offset-4
                  "
                >
                  {profile.title}
                </Link>
              )
            : "Sem perfil"}
        </dd>
        <dt className="font-medium">Status</dt>
        <dd>{ad.status === "active" ? "Ativo" : "Pausado"}</dd>
        <dt className="font-medium">Criado em</dt>
        <dd>{formatSaoPauloDate(ad.createdAt)}</dd>
      </dl>
      <p className="max-w-prose wrap-anywhere whitespace-pre-line">{ad.text}</p>
      <div className="flex flex-wrap items-center gap-3">
        {isPublic && <Button variant="outline" asChild><Link href={`/anuncio/${ad.id}/${ad.slug}`}>Ver no site</Link></Button>}
        <Button variant="outline" asChild><Link href={`/anuncio/${ad.id}/editar`}>Editar anúncio</Link></Button>
        <DeleteAdButton adId={ad.id} />
      </div>
      {ad.businessHidden && <p className="rounded-md bg-muted px-3 py-2">Este anúncio está fora do site porque o negócio dele está oculto.</p>}
    </>
  );
}
