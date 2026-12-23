import { mkdirSync } from "node:fs";
import type { Page, TestInfo } from "@playwright/test";

/** Saves a full-page screenshot of the journey step under the test's `journey/` output and attaches it to the report. */
export async function captureJourneyStep(page: Page, testInfo: TestInfo, name: string) {
  const directory = testInfo.outputPath("journey");
  mkdirSync(directory, { recursive: true });
  const path = `${directory}/${name}.png`;
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path, fullPage: true });
  await testInfo.attach(name, { path, contentType: "image/png" });
}
