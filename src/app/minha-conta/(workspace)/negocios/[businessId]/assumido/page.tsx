import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getAdvertiserProfile } from "@/features/advertiser-profile/actions/getAdvertiserProfile";
import { ClaimedBusinessSteps } from "@/features/business-claim/ClaimedBusinessSteps";
import { approvedOwnRequest, reportDraftRecoveryFailure } from "@/integrations/advertiser-identity/approvedOwnRequest";

export const metadata: Metadata = { title: "Negócio assumido | Tudo Macaé", robots: { index: false, follow: false } };

/** The welcome after an approved claim; only the Business's owner can open it. */
export default async function ClaimedBusinessPage({ params }: PageProps<"/minha-conta/negocios/[businessId]/assumido">) {
  await connection();
  const { businessId } = await params;
  const [business, request] = await Promise.all([
    getAdvertiserProfile(businessId),
    approvedOwnRequest(businessId).catch((error: unknown) => {
      reportDraftRecoveryFailure("/minha-conta/negocios/[businessId]/assumido", businessId, error);
      return null;
    }),
  ]);
  if (!business) notFound();
  return (
    <main className="container mx-auto max-w-2xl px-4 py-10">
      <h1 className="text-3xl font-semibold tracking-tight wrap-anywhere">
        Agora você administra
        {" "}
        {business.title}
      </h1>
      <ClaimedBusinessSteps business={{ id: business.id, title: business.title }} approvedRequest={request} />
    </main>
  );
}
