import type { Metadata } from "next";
import { Card, CardContent, CardHeader, CardTitle } from "@tudomacae/react-primitives/card";
import { getMedia } from "@/features/media/actions/getMedia";
import { MediaForm } from "@/integrations/media/MediaComponents";
import { MediaLibraryCatalog } from "@/integrations/media/MediaComponents";

export const metadata: Metadata = { title: "Acervo de mídia | Tudo Macaé" };

export default async function NewsroomMediaLibraryPage(
  { searchParams }: PageProps<"/redacao/acervo">,
) {
  const query = await searchParams;
  const mediaCursor = typeof query.mediaCursor === "string" ? query.mediaCursor : undefined;
  const libraryPage = await getMedia(mediaCursor);

  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-bold">Acervo de mídia</h2>
      <Card>
        <CardHeader><CardTitle>Cadastrar mídia</CardTitle></CardHeader>
        <CardContent><MediaForm /></CardContent>
      </Card>
      <MediaLibraryCatalog
        media={libraryPage.media}
        {...(mediaCursor ? { cursor: mediaCursor } : {})}
        {...(libraryPage.nextCursor ? { nextCursor: libraryPage.nextCursor } : {})}
        basePath="/redacao/acervo"
        requiresCorrectionReason={libraryPage.requiresCorrectionReason}
      />
    </div>
  );
}
