import { createHostedPhotoObjects } from "./lib/storage/hostedPhotos";
import { createD1HostedPhotoJournal } from "./lib/db/hostedPhotos";
import { createClassifiedsPersistence } from "./classifieds";
import { createClassifiedsPhotos, createClassifiedsPhotoSanitizer } from "./classifiedsPhotos";
import type { PhotoDependencies } from "@tudomacae/classifieds-photos";
import type { D1PersistenceDependencies } from "./lib/db/classifiedsD1Statements";

/** Explicit preparation; importing this entry never activates a provider. */
export function createHostedPhotos(input: Parameters<typeof createHostedPhotoObjects>[0] & { database: D1Database; observeD1?: D1PersistenceDependencies["observe"] }) {
  return createHostedPhotoObjects(input, createD1HostedPhotoJournal(createClassifiedsPersistence({ database: input.database, observe: input.observeD1 })));
}

export function createHostedClassifiedsPhotos(input: {
  database: D1Database; images: Pick<ImagesBinding, "info" | "input"> & { hosted: Parameters<typeof createHostedPhotoObjects>[0]["images"] }; purge: PhotoDependencies["purge"]; observe: PhotoDependencies["observe"];
  observeD1?: D1PersistenceDependencies["observe"]; now?: () => number; newId?: () => string; send?: typeof fetch; context?: Parameters<typeof createHostedPhotoObjects>[0]["context"];
}) {
  const now = input.now ?? Date.now;
  const newId = input.newId ?? (() => crypto.randomUUID());
  return createClassifiedsPhotos({ ...input, now, newId, normalizedMimeType: "image/jpeg", normalize: createClassifiedsPhotoSanitizer(input.images), objects: createHostedPhotos({ database: input.database, observeD1: input.observeD1,
    images: input.images.hosted, send: input.send ?? fetch, now, newId, context: input.context }) });
}
