import { expect, test, vi } from "vitest";
import { createStaticMediaFileInspection, type StaticMediaFileDetails } from "@tudomacae/media/fileInspection";
import { mediaUploadLimits } from "@tudomacae/media/ingestionPolicy";

const signatures = {
  "image/jpeg": new Uint8Array([0xff, 0xd8, 0xff]),
  "image/png": new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
  "image/webp": new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80]),
  "image/gif": new TextEncoder().encode("GIF89a"),
} as const;

test.each(Object.entries(signatures))("accepts the real %s signature with decoded static facts", async (contentType, bytes) => {
  const inspection = createStaticMediaFileInspection({ decode: async () => ({ contentType, width: 1, height: 1, pages: 1 }) as StaticMediaFileDetails });
  await expect(inspection.inspect(bytes)).resolves.toMatchObject({ contentType, width: 1, height: 1 });
});

test("rejects more than the public byte limit before decoding", async () => {
  const decode = vi.fn(async () => ({ contentType: "image/jpeg", width: 1, height: 1, pages: 1 }) as StaticMediaFileDetails);
  const bytes = new Uint8Array(mediaUploadLimits.maxBytes + 1);
  bytes.set(signatures["image/jpeg"]);
  await expect(createStaticMediaFileInspection({ decode }).inspect(bytes)).rejects.toThrow("invalid media file");
  expect(decode).not.toHaveBeenCalled();
});

test.each([
  [new Uint8Array([1, 2, 3]), { contentType: "image/png", width: 1, height: 1, pages: 1 }],
  [signatures["image/png"], { contentType: "image/jpeg", width: 1, height: 1, pages: 1 }],
  [signatures["image/gif"], { contentType: "image/gif", width: 1, height: 1, pages: 2 }],
  [signatures["image/jpeg"], { contentType: "image/jpeg", width: 8_193, height: 1, pages: 1 }],
  [signatures["image/jpeg"], { contentType: "image/jpeg", width: 4_001, height: 4_001, pages: 1 }],
])("rejects invalid signature or decoded static-image facts", async (bytes, details) => {
  const inspection = createStaticMediaFileInspection({ decode: async () => details as StaticMediaFileDetails });
  await expect(inspection.inspect(bytes)).rejects.toThrow("invalid media file");
});
