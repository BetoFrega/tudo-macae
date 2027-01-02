import { createHash, randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { workerFixture } from "../../../_helpers/auth/helpers/workerFixture";

type Owner = { kind: "profile" | "ad"; id: string };

/** A picture with its own words, so a screenshot tells the photos apart. */
async function picture(page: Page, label: string, color: string) {
  const canvas = await page.context().newPage();
  await canvas.setViewportSize({ width: 600, height: 600 });
  await canvas.setContent(`<body style="margin:0;display:grid;place-items:center;height:600px;background:${color};font:700 64px sans-serif;color:#fff;text-align:center">${label}</body>`);
  const bytes = await canvas.screenshot({ type: "png" });
  await canvas.close();
  return bytes;
}

/** Gives the record these photos, with their bytes stored as an upload leaves them. */
export async function seedPhotos(page: Page, { kind, id }: Owner, labels: [string, string][]) {
  const directory = `${kind === "ad" ? "ad-images" : "profile-photos"}/${id}`;
  const photos = labels.map((_, order) => ({ id: `photo-${order}`, path: `${directory}/${randomUUID()}.png`, order }));
  await workerFixture("/set-photos", { kind, id, photos: kind === "ad" ? photos : photos[0]!.path });
  for (const [index, [label, color]] of labels.entries()) {
    const bytes = await picture(page, label, color);
    const item = { path: photos[index]!.path, id: photos[index]!.id, ownerKind: kind, ownerId: id, operationId: randomUUID(), expectedRevision: 1, mimeType: "image/png", size: bytes.length, digest: createHash("sha256").update(bytes).digest("hex"), sourceGeneration: "e2e", title: "", description: "" };
    const response = await fetch(new URL("/__fixture/photos/import", process.env.AUTHENTICATION_API_URL), { method: "POST", body: JSON.stringify({ item, bytes: [...bytes] }) });
    if (!response.ok) throw new Error(`Photo fixture failed: ${await response.text()}`);
  }
}

/** Lets 1h45 pass for the open reports and runs the schedule. */
export const passTheRemovalDeadline = () => workerFixture("/run-report-schedule", { minutes: 106 });
