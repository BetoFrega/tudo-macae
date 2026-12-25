import { expect, type Locator } from "@playwright/test";

/** A card with hidden overflow hides what leaves it, so the page width does not show the cut. */
export async function expectNothingCut(control: Locator) {
  await expect.poll(() => control.evaluate((element) => {
    let cut = 0;
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      if (getComputedStyle(parent).overflowX === "hidden") cut = Math.max(cut, parent.scrollWidth - parent.clientWidth);
    }
    return cut;
  }), "card overflow").toBe(0);
}
