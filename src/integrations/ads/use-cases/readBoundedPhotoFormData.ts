import { readBounded } from "@/lib/boundedStream";
import { InvalidPhotoBytes, prepareAdPhoto } from "./prepareAdPhoto";

export { InvalidPhotoBytes } from "./prepareAdPhoto";
export class PhotoUploadTooLarge extends Error {}

const MAX_PHOTO_REQUEST_BYTES = 4 * 1024 * 1024;

function isValidFilePart([key, value]: [string, FormDataEntryValue], imageCount: number): boolean {
  return value instanceof File && /^file-[0-2]$/.test(key) && Number(key.slice(5)) < imageCount;
}

function assertPhotoFormShape(form: FormData): void {
  const rawImages = form.get("images");
  const images: unknown = JSON.parse(typeof rawImages === "string" ? rawImages : "null");
  if (!Array.isArray(images) || images.length > 3) throw new InvalidPhotoBytes();
  const fileParts = [...form].filter(([key]) => key.startsWith("file-"));
  const fileKeys = new Set(fileParts.map(([key]) => key));
  if (fileParts.length > 3 || fileKeys.size !== fileParts.length
    || !fileParts.every(part => isValidFilePart(part, images.length))) {
    throw new InvalidPhotoBytes();
  }
}

export async function readBoundedPhotoFormData(request: Request): Promise<FormData> {
  if (!request.body) throw new SyntaxError("Missing photo upload body");
  const bytes = await readBounded(request.body, MAX_PHOTO_REQUEST_BYTES);
  if (!bytes) throw new PhotoUploadTooLarge();
  const form = await new Response(new Blob([bytes]), {
    headers: { "content-type": request.headers.get("content-type") ?? "" },
  }).formData();
  assertPhotoFormShape(form);
  for (const [key, value] of form) {
    if (!key.startsWith("file-") || !(value instanceof File)) continue;
    form.set(key, await prepareAdPhoto(value));
  }
  return form;
}
