import type { Media } from "./model";

export function sanitizedMediaPath(media: Pick<Media, "digest" | "storagePath" | "mimeType" | "status">, digest: string): string | null {
  if (!/^[a-f0-9]{64}$/.test(digest) || media.digest !== digest
    || media.storagePath !== `media-staged/sha256-${digest}.webp`
    || media.mimeType !== "image/webp" || !["staged", "active"].includes(media.status)) return null;
  return media.storagePath;
}
