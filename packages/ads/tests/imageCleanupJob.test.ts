import { expect, test } from "vitest";
import { adImageCleanupJobId } from "../imageCleanupJob";

test("an upload receipt cannot delete a later removal job for the same path", () => {
  const path = "ad-images/ad-1/pending/photo.jpg";
  expect(adImageCleanupJobId(path, "upload")).not.toBe(adImageCleanupJobId(path, "remove"));
});
