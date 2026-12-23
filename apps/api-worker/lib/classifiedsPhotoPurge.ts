import { PhotoError, PhotoPurgeError, type PhotoDependencies, type PhotoRecord, type PhotoStore } from "@tudomacae/classifieds-photos";
import { publicImageCacheTag, publicImageCacheGeneration, isValidPublicImageKey } from "@tudomacae/public-image-delivery/cacheTag";
import { createHash } from "node:crypto";
import { classifiedsImageSourceUrl } from "@tudomacae/public-image-delivery/source";
import { createPublicImagePurger, type PublicImagePurgeAdapter } from "@tudomacae/public-image-delivery/purge";

type PublicPhoto = Pick<PhotoRecord, "ownerKind" | "path">;
const cacheKey = (photo: PublicPhoto) => isValidPublicImageKey(photo.path)
  ? photo.path
  : `${photo.ownerKind === "ad" ? "ad-images" : "profile-photos"}/_legacy/${createHash("sha256").update(photo.path).digest("hex")}/source`;

function cachedSourceUrl(path: string, classifiedsOrigin: string) {
  const original = classifiedsImageSourceUrl(path, classifiedsOrigin);
  if (!original) return null;
  const url = new URL(original);
  url.searchParams.set("cache_generation", publicImageCacheGeneration);
  return url.href;
}

/** Removes the cached variants of photos that stay stored, such as those of hidden content; their origin already refuses the public. Resolves with the causes of what stayed cached. */
export function createCachedPhotoPurge(input: { adapter: PublicImagePurgeAdapter; classifiedsOrigin: string; wait(ms: number): Promise<void> }) {
  return async (photos: PublicPhoto[]): Promise<string[]> => {
    const keyed = photos.filter(photo => isValidPublicImageKey(photo.path));
    const results = [await createPublicImagePurger(input).purgeMany(keyed.map(photo => photo.path))];
    for (const photo of photos.filter(photo => !isValidPublicImageKey(photo.path))) {
      // The alias key only supplies the tag; the cached source keeps the raw legacy path.
      const source = cachedSourceUrl(photo.path, input.classifiedsOrigin);
      const adapter: PublicImagePurgeAdapter = { isConfigured: () => source !== null && input.adapter.isConfigured(), purge: (target, signal) => input.adapter.purge({ ...target, files: [source!] }, signal) };
      results.push(await createPublicImagePurger({ ...input, adapter }).purge(cacheKey(photo)));
    }
    return results.flatMap(result => result.failures.map(({ layer, cause }) => `${layer}_${cause}`));
  };
}

export function createClassifiedsPhotoPurge(input: {
  store: PhotoStore; adapter: PublicImagePurgeAdapter; classifiedsOrigin: string;
  verifyVisibility(record: PhotoRecord): Promise<boolean>; wait(ms: number): Promise<void>;
}): PhotoDependencies["purge"] {
  return {
    async prepare(record) {
      const source = cachedSourceUrl(record.path, input.classifiedsOrigin);
      if (!source) throw new PhotoPurgeError([{ layer: "resizing", cause: "configuration" }]);
      // Raw legacy keys bypass Worker caching. Their source URLs still require
      // both purge layers; a safe alias supplies the shared retry protocol's tag.
      const tag = await publicImageCacheTag(cacheKey(record));
      await input.store.transact(async (tx) => {
        const live = await tx.photo(record.path);
        if (!live || live.status !== "retiring" || live.claimToken !== record.claimToken) throw new PhotoError("conflict", "A limpeza mudou antes da purga.");
        if (!live.purgeSources) tx.savePhoto({ ...live, purgeTag: tag, purgeSources: [source] });
      });
    },
    async verify(record) {
      const live = await input.store.transact(tx => tx.photo(record.path));
      if (!live?.purgeSources || !live.purgeTag || live.claimToken !== record.claimToken) return { success: false, failures: [{ layer: "metadata", cause: "conflict" }] };
      // The adapter purges the sources recorded by `prepare`, whichever origin they name.
      const purger = createPublicImagePurger({ classifiedsOrigin: input.classifiedsOrigin, wait: input.wait,
        adapter: { isConfigured: () => input.adapter.isConfigured(), purge: (target, signal) => input.adapter.purge({ ...target, tags: [live.purgeTag!], files: live.purgeSources! }, signal) } });
      const result = await purger.purge(cacheKey(record));
      if (!result.success) return { success: false, failures: result.failures.map(({ layer, cause }) => ({ layer, cause })) };
      try {
        return await input.verifyVisibility(record) ? { success: true } : { success: false, failures: [{ layer: "visibility", cause: "verification" }] };
      }
      catch { return { success: false, failures: [{ layer: "visibility", cause: "transport" }] }; }
    },
  };
}
