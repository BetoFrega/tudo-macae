import type { AdImage, AdStatus } from "./types";

export function hasCompletedPublication(record: { publicationState?: string }): boolean {
  return !record.publicationState || record.publicationState === "published";
}

export function hasPendingPublication(record: { publicationState?: unknown }): boolean {
  return typeof record.publicationState === "string" && ["pending", "publishing", "deleting"].includes(record.publicationState);
}

/** An Ad stored without status is paused. */
export function adStatus(record: { status?: AdStatus | "" | null }): AdStatus {
  return record.status || "paused";
}

export function canDiscoverAd(record: { publicationState?: string; status: string; deleting?: boolean; testFixture?: unknown; moderation?: unknown }): boolean {
  return hasCompletedPublication(record) && record.status === "active" && !record.deleting && record.moderation === undefined && record.testFixture !== true;
}

/** `withheld` lists, by path, the photos that a report or an administrator took off the site. */
export function visibleAdImages(images: unknown, withheld?: unknown): AdImage[] {
  const off = Array.isArray(withheld) ? withheld : [];
  return Array.isArray(images) ? images.filter((image: AdImage) => image.pending !== true && !off.includes(image.path)) : [];
}

/** Construction for the domain seam probe; callers import the functions directly. */
export function createAdVisibility() {
  return { adStatus, hasCompletedPublication, hasPendingPublication, canDiscoverAd, visibleAdImages };
}
