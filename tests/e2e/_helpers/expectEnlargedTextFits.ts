import { expect, type Page } from "@playwright/test";

/** At 200% text in a wide font, the page has no sideways scroll at each width, before and after `check`, which runs further assertions at that width. */
export async function expectEnlargedTextFits(page: Page, widths: number[], check?: (width: number) => Promise<void>) {
  const desktop = page.viewportSize()!;
  await page.evaluate(() => {
    // Buttons animate their size, and a page measured midway still fits.
    // The system font differs between machines, and a narrow one hides a cut that a wide one shows.
    const measuring = document.createElement("style");
    measuring.id = "enlarged-text";
    measuring.textContent = "* { transition: none !important; font-family: 'DejaVu Sans' !important; }";
    document.head.append(measuring);
    document.documentElement.style.fontSize = "200%";
  });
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
  });
  await page.setViewportSize(desktop);
}
