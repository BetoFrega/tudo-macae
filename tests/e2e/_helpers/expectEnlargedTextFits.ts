import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";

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
