import { photoByteLimit, photoMimeType } from "@tudomacae/classifieds-photos";

export class InvalidPhotoBytes extends Error {}

/** The API Worker decodes and re-encodes photos; this only rejects envelopes it would refuse. */
export async function prepareAdPhoto(file: File) {
  if (!file.size || file.size > photoByteLimit || !photoMimeType.safeParse(file.type).success) throw new InvalidPhotoBytes();
  return file;
}
