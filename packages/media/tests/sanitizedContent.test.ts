import { expect, test } from "vitest";
import { sanitizedMediaPath } from "../sanitizedContent";
import type { Media } from "../model";

const digest = "b".repeat(64);
const media: Media = {
  id: "photo", status: "staged", revision: 2, digest,
  storagePath: `media-staged/sha256-${digest}.webp`, mimeType: "image/webp", createdAt: 1, updatedAt: 2,
  kind: "article-image", alt: "Ponte", caption: "", provenance: { origin: "own-production", displayBasis: "own-production", creator: "Ana", credit: "Ana", acquiredAt: 1 },
};

test("resolves the immutable sanitized object of staged and active media", () => {
  expect(sanitizedMediaPath(media, digest)).toBe(`media-staged/sha256-${digest}.webp`);
  expect(sanitizedMediaPath({ ...media, status: "active" }, digest)).toBe(`media-staged/sha256-${digest}.webp`);
});

test("refuses a changed digest, a quarantine object and a non-WebP object", () => {
  expect(sanitizedMediaPath(media, "c".repeat(64))).toBeNull();
  expect(sanitizedMediaPath(media, "not-a-digest")).toBeNull();
  expect(sanitizedMediaPath({ ...media, storagePath: "quarantine/file" }, digest)).toBeNull();
  expect(sanitizedMediaPath({ ...media, mimeType: "image/png" }, digest)).toBeNull();
});
