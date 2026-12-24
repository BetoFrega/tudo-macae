import { buildPublicationDrafts } from "./lib/publicationDrafts";
export { personalProfileExistsMessage } from "./client";
import type { PendingAdPublication, PublicationContact } from "./client";

export interface PublicationRecord extends PendingAdPublication {
  publicationState?: string;
  status: string;
  slug: string;
  images: NonNullable<PendingAdPublication["images"]>;
  pendingImageCleanupPaths?: string[];
  pendingImageCleanupClaims?: string[];
  pendingImageUploadReservations?: { path: string; expiresAt?: number | undefined }[];
}

export interface PublicationProfileRecord {
  userId?: string | undefined;
  title?: unknown;
  contacts?: unknown;
  revision?: number;
  activityAreas?: PublicationActivityArea[];
}

export interface PublicationActivityArea {
  categoryId: string;
  subcategoryId: string;
}

export interface PublicationProfileWrite {
  userId: string;
  title: string;
  contacts: PublicationContact[];
  updatedAt: number;
  revision: number;
  createdAt?: number;
  description?: string;
  identityType?: "personal" | "business";
  referredBy?: string;
  activityAreas?: PublicationActivityArea[];
}

export interface PublicationDraftTransaction {
  read(): Promise<PublicationRecord | null>;
  readProfile(profileId: string): Promise<PublicationProfileRecord | null>;
  personalProfileOf(userId: string): Promise<string | null>;
  isActivityAreaActive(area: PublicationActivityArea): Promise<boolean>;
  /** Merge profile fields and associate it with this publication atomically. */
  saveProfile(profileId: string, profile: PublicationProfileWrite): void;
  save(record: PublicationRecord): void;
  updatePublication(fields: { publicationState: string; status?: string; slug?: string; updatedAt?: number; publishedAt?: number }): void;
  deletePublication(): void;
}

export interface PublicationDraftStore {
  read(id: string): Promise<PublicationRecord | null>;
  list(userId: string): Promise<PublicationRecord[]>;
  /** Re-runs the decision against fresh reads when a concurrent write wins. */
  transact<T>(id: string, decide: (transaction: PublicationDraftTransaction) => Promise<T>): Promise<T>;
}

export interface PublishedAd {
  adId: string;
  slug: string;
  categoryId: string;
  subcategoryId: string;
  advertiserProfileId: string;
}

export interface PublicationDraftDependencies {
  store: PublicationDraftStore;
  now(): number;
}

export function createPublicationDrafts(dependencies: PublicationDraftDependencies) {
  return buildPublicationDrafts(dependencies);
}
