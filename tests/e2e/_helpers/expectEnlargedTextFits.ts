import { expect, type Locator, type Page } from "@playwright/test";

/** At 200% text, the page has no sideways scroll at each width. `check` runs further assertions at that width. */
export async function expectEnlargedTextFits(page: Page, widths: number[], check?: (width: number) => Promise<void>) {
  const desktop = page.viewportSize()!;
  await page.evaluate(() => {
    // Buttons animate their size, and a page measured midway still fits.
    const withoutTransitions = document.createElement("style");
    withoutTransitions.id = "without-transitions";
    withoutTransitions.textContent = "* { transition: none !important; }";
    document.head.append(withoutTransitions);
    document.documentElement.style.fontSize = "200%";
  });
  for (const width of widths) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}px page`).toBeLessThanOrEqual(0);
    await check?.(width);
  }
  await page.evaluate(() => {
    document.documentElement.style.removeProperty("font-size");
    document.getElementById("without-transitions")!.remove();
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
