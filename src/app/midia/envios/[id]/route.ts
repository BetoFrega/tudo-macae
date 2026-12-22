import { mediaUploadLimits } from "@tudomacae/media/ingestionPolicy";
import { responseFailure } from "@tudomacae/editorial-media/client";
import { readBounded } from "@/lib/boundedStream";
import { reportMediaFailure, type WorkerMedia, workerMedia } from "@/packages/media-api";

const noStore = { "cache-control": "private, no-store" };

function unavailable(error: unknown) {
  reportMediaFailure(error, "media.upload.bytes", "/midia/envios/[id]");
  return new Response(null, { status: 503, headers: noStore });
}

/** The bytes go to the Worker's reservation with the editor's session. */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let worker: WorkerMedia;
  try {
    worker = await workerMedia();
  }
  catch (error) {
    return unavailable(error);
  }
  if (Number(request.headers.get("content-length") ?? 0) > mediaUploadLimits.maxBytes) return new Response(null, { status: 413, headers: noStore });
  const body = request.body ? await readBounded(request.body, mediaUploadLimits.maxBytes) : new Uint8Array(0);
  if (!body) return new Response(null, { status: 413, headers: noStore });
  let response: Response;
  try {
    response = await worker.upload(id, body.buffer, request.headers.get("content-type") ?? "");
  }
  catch (error) {
    return unavailable(error);
  }
  await response.body?.cancel();
  if (response.status >= 500) reportMediaFailure(responseFailure(response), "media.upload.bytes", "/midia/envios/[id]");
  return new Response(null, { status: response.status, headers: noStore });
}
