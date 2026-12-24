import { expect, type Page } from "@playwright/test";

/** At 200% text, the page has no sideways scroll at each width. `check` runs further assertions at that width. */
export async function expectEnlargedTextFits(page: Page, widths: number[], check?: (width: number) => Promise<void>) {
  const desktop = page.viewportSize()!;
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  for (const width of widths) {
    await page.setViewportSize({ width, height: 844 });
    // Buttons animate their size, and a page measured midway still fits.
    await page.evaluate(() => Promise.all(document.getAnimations().map(animation => animation.finished)).then(() => undefined));
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}px page`).toBeLessThanOrEqual(0);
    await check?.(width);
  }
  await page.evaluate(() => {
    document.documentElement.style.removeProperty("font-size");
  });
  await page.setViewportSize(desktop);
}
