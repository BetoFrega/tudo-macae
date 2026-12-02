import { z } from "zod";

/** A private photo the claimant sent as proof; only administrators read it, through `readPhoto`. */
export interface BusinessClaimPhoto {
  id: string;
  mimeType: BusinessClaimPhotoType;
}

/** Proof a claimant offers; a reviewer confirms it before any ownership changes. Photos serve claimants without a CNPJ. */
export type BusinessClaimEvidence = { kind: "cnpj"; cnpj: string } | { kind: "photos"; photos: BusinessClaimPhoto[] };

/** How the reviewer confirmed the claimant controls the Business. A call fits any evidence; the other two fit only their own kind. */
export const businessClaimVerifications = ["published_contact_call", "cnpj_registry_match", "photo_evidence_match"] as const;
export type BusinessClaimVerification = typeof businessClaimVerifications[number];
const verificationEvidence: Partial<Record<BusinessClaimVerification, BusinessClaimEvidence["kind"]>> = {
  cnpj_registry_match: "cnpj", photo_evidence_match: "photos",
};

export const businessClaimPhotoTypes = ["image/jpeg", "image/png", "image/webp"] as const;
export type BusinessClaimPhotoType = typeof businessClaimPhotoTypes[number];
export const maxBusinessClaimPhotos = 3;
/** Sum of every photo in one claim. It keeps the form under the 1 MB Server Action body limit, with room for the text fields. */
export const maxBusinessClaimPhotoBytes = 900 * 1024;

/** Private bytes behind a claim's photos. Keys are opaque; the adapter decides where they live. */
export interface BusinessClaimPhotoStore {
  put(key: string, bytes: Uint8Array, mimeType: BusinessClaimPhotoType): Promise<void>;
  get(key: string): Promise<{ bytes: Uint8Array; mimeType: string } | null>;
  delete(key: string): Promise<void>;
}

export function businessClaimPhotoKey(businessId: string, claimId: string, photoId: string) {
  return `business-claims/${businessId}/${claimId}/${photoId}`;
}

/** The type comes from the file's signature, never from the name or the declared MIME type. */
export function businessClaimPhotoType(bytes: Uint8Array): BusinessClaimPhotoType | null {
  const starts = (offset: number, ...values: number[]) => values.every((value, index) => bytes[offset + index] === value);
  if (starts(0, 0xFF, 0xD8, 0xFF)) return "image/jpeg";
  if (starts(0, 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)) return "image/png";
  if (starts(0, 0x52, 0x49, 0x46, 0x46) && starts(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  return null;
}

/** Brazilian CNPJ check digits (Receita Federal, module 11). Accepts any punctuation. */
export function normalizeCnpj(value: string): string | null {
  const digits = value.replace(/\D/gu, "");
  if (digits.length !== 14 || /^(\d)\1{13}$/u.test(digits)) return null;
  const check = (length: number) => {
    const weights = length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = weights.reduce((total, weight, index) => total + weight * Number(digits[index]), 0);
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return check(12) === Number(digits[12]) && check(13) === Number(digits[13]) ? digits : null;
}

/** Raw photo bytes become typed photos; `message` names the photos field for the claimant. */
export function businessClaimPhotosSchema(message: string) {
  return z.array(z.instanceof(Uint8Array)).min(1).max(maxBusinessClaimPhotos).transform((photos, context) => {
    const types = photos.map(businessClaimPhotoType);
    const size = photos.reduce((total, photo) => total + photo.byteLength, 0);
    if (size > maxBusinessClaimPhotoBytes || types.some(type => !type)) context.addIssue({ code: "custom", message });
    return photos.map((bytes, index) => ({ bytes, mimeType: types[index]! }));
  });
}

/** Approving with `verification` requires this evidence kind; undefined fits any evidence. */
export function requiredEvidence(verification: BusinessClaimVerification) {
  return verificationEvidence[verification];
}

/** Stores the photos before the claim commits; the caller deletes `keys` when no claim ends up referencing them. */
export async function storeBusinessClaimPhotos(store: BusinessClaimPhotoStore, businessId: string, claimId: string, photos: Array<{ bytes: Uint8Array; mimeType: BusinessClaimPhotoType }>, newId: () => string) {
  const identified = photos.map(photo => ({ ...photo, id: newId() }));
  const keys = identified.map(photo => businessClaimPhotoKey(businessId, claimId, photo.id));
  await Promise.all(identified.map((photo, index) => store.put(keys[index]!, photo.bytes, photo.mimeType)));
  const evidence: BusinessClaimEvidence = { kind: "photos", photos: identified.map(({ id, mimeType }) => ({ id, mimeType })) };
  return { evidence, keys };
}

export function photosOf(claim: { evidence: BusinessClaimEvidence } | undefined): BusinessClaimPhoto[] {
  return claim?.evidence.kind === "photos" ? claim.evidence.photos : [];
}
