import { z } from "zod";
import { staticMediaContentTypeFromSignature } from "@tudomacae/media/fileInspection";

/** A private photo the claimant sent as proof; only administrators read it, through `readPhoto`. */
export interface BusinessClaimPhoto {
  id: string;
  mimeType: BusinessClaimPhotoType;
}

/** Proof a claimant offers; a reviewer confirms it before any ownership changes. Photos serve claimants without a CNPJ. */
export type BusinessClaimEvidence = { kind: "cnpj"; cnpj: string } | { kind: "photos"; photos: BusinessClaimPhoto[] };
/** `whatsapp` is a message already received from the page's own number, so no reviewer ever sees it pending. */
export type RecordedClaimEvidence = BusinessClaimEvidence | { kind: "whatsapp" };

/** How the reviewer confirmed the claimant controls the Business. A call fits any evidence; the other two fit only their own kind. */
export const businessClaimVerifications = ["published_contact_call", "cnpj_registry_match", "photo_evidence_match"] as const;
export type BusinessClaimVerification = typeof businessClaimVerifications[number];
/** Every check a decision may record. No reviewer can choose the WhatsApp message: only a received one decides with it. */
export const recordedClaimVerifications = [...businessClaimVerifications, "published_whatsapp_message"] as const;
export type RecordedClaimVerification = typeof recordedClaimVerifications[number];
const verificationEvidence: Partial<Record<RecordedClaimVerification, BusinessClaimEvidence["kind"]>> = {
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

/** The type comes from the file's signature, never from the name or the declared MIME type. GIF is refused: proof is a still photo. */
export function businessClaimPhotoType(bytes: Uint8Array): BusinessClaimPhotoType | null {
  const type = staticMediaContentTypeFromSignature(bytes);
  return type === "image/gif" ? null : type;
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

/**
 * A check fits only its own kind of evidence; photos alone never settle a dispute, which needs a call.
 * A contest takes the page from its owner, so only a call to the phones published before the transfer settles it.
 */
export function verificationFits(verification: RecordedClaimVerification, claim: { evidence: RecordedClaimEvidence }, context: { pendingClaims: number; contest: boolean }) {
  if (context.contest) return verification === "published_contact_call";
  const required = verificationEvidence[verification];
  if (required && required !== claim.evidence.kind) return false;
  return verification !== "photo_evidence_match" || context.pendingClaims === 1;
}

/** Stores the photos before the claim commits; the caller deletes `keys` when no claim ends up referencing them. */
export async function storeBusinessClaimPhotos(store: BusinessClaimPhotoStore, businessId: string, claimId: string, photos: Array<{ bytes: Uint8Array; mimeType: BusinessClaimPhotoType }>, newId: () => string) {
  const identified = photos.map(photo => ({ ...photo, id: newId() }));
  const keys = identified.map(photo => businessClaimPhotoKey(businessId, claimId, photo.id));
  await Promise.all(identified.map((photo, index) => store.put(keys[index]!, photo.bytes, photo.mimeType)));
  const evidence: BusinessClaimEvidence = { kind: "photos", photos: identified.map(({ id, mimeType }) => ({ id, mimeType })) };
  return { evidence, keys };
}

export function photosOf(claim: { evidence: RecordedClaimEvidence } | undefined): BusinessClaimPhoto[] {
  return claim?.evidence.kind === "photos" ? claim.evidence.photos : [];
}
