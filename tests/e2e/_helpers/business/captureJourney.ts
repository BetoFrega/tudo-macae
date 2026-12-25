import { mkdirSync } from "node:fs";
import type { Page, TestInfo } from "@playwright/test";

/** Attaches a full-page capture of one step of a claim journey. */
export async function captureJourney(page: Page, testInfo: TestInfo, name: string) {
  const directory = testInfo.outputPath("journey");
  mkdirSync(directory, { recursive: true });
  const path = `${directory}/${name}.png`;
  // A full-page capture of a scrolled page paints the sticky header mid-image.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path, fullPage: true });
  await testInfo.attach(name, { path, contentType: "image/png" });
}
