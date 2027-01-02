import type { Metadata } from "next";
import { OfferingCatalogEntry } from "@/features/business-offering-catalog/OfferingCatalogEntry";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Button } from "@tudomacae/react-primitives/button";
import { Loading } from "@/components/ui/loading";
import { adminGetAdvertiserProfile } from "@/features/advertiser-profile/actions/adminGetAdvertiserProfile";
import AdminAdvertiserProfileForm from "@/features/advertiser-profile/components/AdminAdvertiserProfileForm";
import { getCategoriesLive } from "@/features/categories/actions/getCategories";
import { removeUndefinedFields } from "@/lib/utils";
import { WithheldPhotos } from "@/features/content-report/WithheldPhotos";
import { ModerationPanel } from "@/features/moderation/ModerationPanel";
import { contentReports } from "@/packages/classifieds-api/contentReports";
import { contentModerationVisible } from "@/integrations/advertiser-identity/contentModerationVisibility";
import { identityTypeOf, isClaimableAdvertiserProfile } from "@tudomacae/advertiser-identity/model";
import { connection } from "next/server";

interface EditAdvertiserProfilePageProps {
  params: Promise<{ id: string }>;
}

export const metadata: Metadata = { title: "Editar perfil de anunciante | Tudo Macaé" };

export default async function AdminEditAdvertiserProfilePage({
  params,
}: EditAdvertiserProfilePageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <AsyncComponent params={params} />
    </Suspense>
  );
}

const AsyncComponent: React.FC<{
  params: EditAdvertiserProfilePageProps["params"];
}> = async ({ params }) => {
  await connection();
  const { id } = await params;
  const [profile, categories, canHide, withheld] = await Promise.all([
    adminGetAdvertiserProfile(id),
    getCategoriesLive(),
    contentModerationVisible(),
    contentReports.listWithheld({ kind: "business", id }),
  ]);

  if (!profile) {
    notFound();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="
          min-w-0 flex-1 basis-44 text-2xl font-bold wrap-break-word
        "
        >
          Editar Perfil de Anunciante
        </h2>
        <Button variant="outline" asChild>
          <Link href="/admin/perfis">Voltar</Link>
        </Button>
      </div>
      <Suspense fallback={null}>
        <OfferingCatalogEntry businessId={profile.id} />
      </Suspense>
      {canHide && !profile.moderation && identityTypeOf(profile) === "personal"
        ? <p className="rounded-md bg-muted px-3 py-2 text-sm">Um perfil pessoal não pode ser ocultado. Oculte os anúncios dele um a um.</p>
        : <ModerationPanel kind="business" id={profile.id} moderation={profile.moderation} canHide={canHide} hasOwner={Boolean(profile.userId)} />}
      <WithheldPhotos kind="business" id={profile.id} photos={withheld} />
      <AdminAdvertiserProfileForm
        profileId={profile.id}
        ownerReceivesReason={canHide && Boolean(profile.userId) && !profile.moderation?.noticeWithheld}
        initialData={removeUndefinedFields({
          title: profile.title,
          description: profile.description,
          contacts: profile.contacts,
          activityAreas: profile.activityAreas,
          sourceUrl: profile.source?.url,
          claimable: isClaimableAdvertiserProfile(profile),
          revision: profile.revision ?? 1,
        })}
        categories={categories}
      />
    </div>
  );
};
