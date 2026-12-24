import { createPhotoLifecycle, type PhotoDependencies, type PhotoObjects } from "@tudomacae/classifieds-photos";
import { createD1ClassifiedsPersistence } from "./lib/db/classifieds";
import type { D1PersistenceDependencies } from "./lib/db/classifiedsD1Statements";
import { createD1PhotoStore } from "./lib/db/classifiedsPhotos";
import { createClassifiedsPhotoDecoder } from "./lib/storage/classifiedsPhotoDecoder";
import { sha256 } from "./lib/sha256";

export function createClassifiedsPhotos(input: {
  database: D1Database; objects: PhotoObjects; images: Pick<ImagesBinding, "info" | "input">; purge: PhotoDependencies["purge"]; observe: PhotoDependencies["observe"];
  observeD1?: D1PersistenceDependencies["observe"]; now?: () => number; newId?: () => string;
  normalize?: PhotoDependencies["normalize"]; normalizedMimeType?: PhotoDependencies["normalizedMimeType"];
}) {
  const persistence = createD1ClassifiedsPersistence({ database: input.database, observe: input.observeD1 });
  return createPhotoLifecycle({
    store: createD1PhotoStore(input.database, persistence), objects: input.objects,
    decode: createClassifiedsPhotoDecoder(input.images),
    normalize: input.normalize, normalizedMimeType: input.normalizedMimeType,
    now: input.now ?? Date.now, newId: input.newId ?? (() => crypto.randomUUID()),
    digest: async bytes => sha256(bytes), purge: input.purge, observe: input.observe,
  });
}
export { createD1PhotoStore } from "./lib/db/classifiedsPhotos";
export { createCachedPhotoPurge, createClassifiedsPhotoPurge } from "./lib/classifiedsPhotoPurge";
export { createClassifiedsPhotoDecoder, createClassifiedsPhotoSanitizer, ClassifiedsPhotoDecodeUnavailable } from "./lib/storage/classifiedsPhotoDecoder";
