import { readFileSync } from "node:fs";
import { expect, type Locator, type Page } from "@playwright/test";

/** DejaVu Sans, cut down to the Latin characters: a wide font shows a cut that a narrow system font hides. */
const wideFont = (["DejaVuSans", "DejaVuSans-Bold"] as const).map((file, index) => ({
  weight: index ? "600 900" : "100 500",
  data: readFileSync(new URL(`../fixtures/fonts/${file}.woff2`, import.meta.url), "base64"),
}));

/** At 200% text in a wide font, the page has no sideways scroll at each width, before and after `check`, which runs further assertions at that width. */
export async function expectEnlargedTextFits(page: Page, widths: number[], check?: (width: number) => Promise<void>) {
  const desktop = page.viewportSize()!;
  await page.evaluate(async (faces) => {
    // A face that fails to load rejects here, so no journey measures a fallback font.
    for (const { weight, data } of faces) {
      const bytes = Uint8Array.from(atob(data), character => character.charCodeAt(0));
      document.fonts.add(await new FontFace("Enlarged Text", bytes, { weight }).load());
    }
    // Buttons animate their size, and a page measured midway still fits.
    const measuring = document.createElement("style");
    measuring.id = "enlarged-text";
    measuring.textContent = "* { transition: none !important; font-family: 'Enlarged Text' !important; }";
    document.head.append(measuring);
    document.documentElement.style.fontSize = "200%";
  }, wideFont);
  const expectNoSidewaysScroll = (width: number) => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}px page`).toBeLessThanOrEqual(0);
  for (const width of widths) {
    await page.setViewportSize({ width, height: 844 });
    await expectNoSidewaysScroll(width);
    if (!check) continue;
    await check(width);
    await expectNoSidewaysScroll(width);
  }
  await page.evaluate(() => {
    document.documentElement.style.removeProperty("font-size");
    document.getElementById("enlarged-text")!.remove();
    for (const face of [...document.fonts].filter(({ family }) => family.includes("Enlarged Text"))) document.fonts.delete(face);
  });
  await page.setViewportSize(desktop);
}

/** At 200% text, the open `dialog` stays inside the window at each width and scrolls its own content instead of spilling past its edges. `firstWidthScreenshot` saves the first width. */
export async function expectDialogFitsEnlarged(page: Page, dialog: Locator, widths: number[], firstWidthScreenshot?: string) {
  const desktop = page.viewportSize()!;
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  for (const width of widths) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => dialog.evaluate((node) => {
      const box = node.getBoundingClientRect();
      const outside = Math.max(0, -box.top, box.bottom - innerHeight, -box.left, box.right - innerWidth);
      return outside + Math.max(0, node.scrollWidth - node.clientWidth);
    }), `${width}px dialog`).toBeLessThanOrEqual(0);
    if (firstWidthScreenshot && width === widths[0]) await page.screenshot({ path: firstWidthScreenshot });
  }
  await page.evaluate(() => {
    document.documentElement.style.removeProperty("font-size");
  });
  await page.setViewportSize(desktop);
}
