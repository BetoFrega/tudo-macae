import { PhotoError, PhotoPurgeError, type PhotoDependencies, type PhotoRecord, type PhotoStore } from "@tudomacae/classifieds-photos";
import { publicImageCacheTag, publicImageCacheGeneration } from "@tudomacae/public-image-delivery/cacheTag";
import { classifiedsImageSourceUrl } from "@tudomacae/public-image-delivery/source";
import { createPublicImagePurger, type PublicImagePurgeAdapter } from "@tudomacae/public-image-delivery/purge";

function cachedSourceUrl(path: string, classifiedsOrigin: string) {
  const original = classifiedsImageSourceUrl(path, classifiedsOrigin);
  if (!original) return null;
  const url = new URL(original);
  url.searchParams.set("cache_generation", publicImageCacheGeneration);
  return url.href;
}

/** Removes the cached variants of photos that stay stored, such as those of hidden content; their origin already refuses the public. Resolves with the causes of what stayed cached. */
export function createCachedPhotoPurge(input: { adapter: PublicImagePurgeAdapter; classifiedsOrigin: string; wait(ms: number): Promise<void> }) {
  return async (photos: Pick<PhotoRecord, "path">[]): Promise<string[]> => {
    const { failures } = await createPublicImagePurger(input).purgeMany(photos.map(photo => photo.path));
    return failures.map(({ layer, cause }) => `${layer}_${cause}`);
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
      const tag = await publicImageCacheTag(record.path);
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
      const result = await purger.purge(record.path);
      if (!result.success) return { success: false, failures: result.failures.map(({ layer, cause }) => ({ layer, cause })) };
      try {
        return await input.verifyVisibility(record) ? { success: true } : { success: false, failures: [{ layer: "visibility", cause: "verification" }] };
      }
      catch { return { success: false, failures: [{ layer: "visibility", cause: "transport" }] }; }
    },
  };
}
