import { isValidPublicImageKey } from "@tudomacae/public-image-delivery/cacheTag";

export function createPhotoPathPolicy(digest: (bytes: Uint8Array) => Promise<string>) {
  async function directory(kind: "ad" | "profile", ownerId: string) {
    const prefix = kind === "ad" ? "ad-images" : "profile-photos";
    const direct = `${prefix}/${ownerId}/`;
    if (ownerId !== "_legacy" && isValidPublicImageKey(`${direct}photo.webp`)) return direct;
    return `${prefix}/_legacy/${await digest(new TextEncoder().encode(ownerId))}/`;
  }
  async function owns(record: { ownerKind: "ad" | "profile"; ownerId: string; path: string }) {
    return record.path.startsWith(await directory(record.ownerKind, record.ownerId)) && isValidPublicImageKey(record.path);
  }
  return { directory, owns };
}
