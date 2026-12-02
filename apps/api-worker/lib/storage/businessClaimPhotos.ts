import type { BusinessClaimPhotoStore } from "@tudomacae/advertiser-identity/businessClaim";

/** A private bucket: no public URL or custom domain serves it; only administrators read it through the claim review. */
export function createR2BusinessClaimPhotoStore(bucket: R2Bucket): BusinessClaimPhotoStore {
  return {
    async put(key, bytes, mimeType) {
      await bucket.put(key, bytes, { httpMetadata: { contentType: mimeType } });
    },
    async get(key) {
      const object = await bucket.get(key);
      if (!object) return null;
      return { bytes: new Uint8Array(await object.arrayBuffer()), mimeType: object.httpMetadata?.contentType ?? "application/octet-stream" };
    },
    async delete(key) {
      await bucket.delete(key);
    },
  };
}
