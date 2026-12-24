import { expect, test } from "vitest";
import { adImageDirectoryPrefix, isAdImagePath } from "../imagePath";

test.each(["ad-1", "negócio", "🏖️ 1", "_legacy"])("accepts only safe paths inside the directory of %s", (id) => {
  const directory = adImageDirectoryPrefix(id);
  expect(isAdImagePath(id, `${directory}photo.webp`)).toBe(true);
  expect(isAdImagePath(id, `${directory}pending/photo.webp`)).toBe(true);
  expect(isAdImagePath(id, `${directory.slice(0, -1)}-other/photo.webp`)).toBe(false);
  expect(isAdImagePath(id, "ad-images/victim/photo.webp")).toBe(false);
  for (const suffix of ["", "../victim/photo.webp", "pending/../photo.webp", "/photo.webp", "%2e%2e/photo.webp", "bad name.webp", "folder\\photo.webp"]) {
    expect(isAdImagePath(id, `${directory}${suffix}`)).toBe(false);
  }
});

test("an id that does not fit a public path owns only its hashed directory", () => {
  const directory = adImageDirectoryPrefix("negócio");
  expect(directory).toMatch(/^ad-images\/_legacy\/[a-f0-9]{64}\/$/);
  expect(isAdImagePath("negócio", "ad-images/negócio/photo.webp")).toBe(false);
  expect(isAdImagePath("_legacy", `${directory}photo.webp`)).toBe(false);
  expect(isAdImagePath("_legacy", "ad-images/_legacy/photo.webp")).toBe(false);
});
