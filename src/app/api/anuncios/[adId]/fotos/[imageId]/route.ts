import { classifiedsPhotoCredential, classifiedsPhotos } from "@/packages/classifieds-api/photos";
import { publicImageDeviceSizes, publicImageSizes } from "@tudomacae/public-image-delivery/contract";
import { publicationIdentifier } from "@tudomacae/ads/validation";
import { reportPhotoRouteFailure } from "@/integrations/ads/photoRouteFailure";

const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Vary": "Cookie, Accept" };
const widths = new Set<number>([...publicImageDeviceSizes, ...publicImageSizes]);

function requestedWidth(request: Request) {
  const widthParam = new URL(request.url).searchParams.get("w");
  return widthParam === null ? undefined : Number(widthParam);
}

async function readPublishedPhoto(adId: string, imageId: string, width: number | undefined, operationId: string, accept: string | undefined) {
  return classifiedsPhotos().readAd(adId, imageId, false, await classifiedsPhotoCredential(), operationId, width, accept);
}

export async function GET(request: Request, { params }: { params: Promise<{ adId: string; imageId: string }> }) {
  const { adId, imageId } = await params;
  if (!publicationIdentifier.safeParse(adId).success || !publicationIdentifier.safeParse(imageId).success) return new Response(null, { status: 404, headers });
  const width = requestedWidth(request);
  if (width !== undefined && !widths.has(width)) return new Response(null, { status: 400, headers });
  const operationId = crypto.randomUUID();
  try {
    const result = await readPublishedPhoto(adId, imageId, width, operationId, request.headers.get("accept") ?? undefined);
    if (!result) return new Response(null, { status: 404, headers });
    return new Response(new Uint8Array(result.bytes), { headers: { ...headers, "Content-Type": result.mimeType } });
  }
  catch (error) {
    reportPhotoRouteFailure({
      event: "ads.published_photo.read_failed", outcome: "unexpected_failure",
      route: "/api/anuncios/[adId]/fotos/[imageId]", operationId,
    }, error);
    return new Response(null, { status: 503, headers: { ...headers, "X-Operation-Id": operationId } });
  }
}
