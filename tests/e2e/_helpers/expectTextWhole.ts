import { expect, type Locator } from "@playwright/test";

/** Every line of the text is painted: inside the element, each ancestor that clips it, and the screen. */
export async function expectTextWhole(element: Locator) {
  await expect(element).toBeVisible();
  await expect.poll(() => element.evaluate((root) => {
    // A tall element can stay partly below the screen, which is not a cut: center it.
    root.scrollIntoView({ block: "center", behavior: "instant" });
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const cut: string[] = [];
    let measured = false;
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.textContent?.trim()) continue;
      measured = true;
      const range = document.createRange();
      range.selectNodeContents(node);
      const lines = [...range.getClientRects()];
      const boxes = [root.getBoundingClientRect(), new DOMRect(0, 0, innerWidth, innerHeight)];
      for (let parent = node.parentElement; parent; parent = parent.parentElement) {
        if (getComputedStyle(parent).overflow !== "visible") boxes.push(parent.getBoundingClientRect());
      }
      const inside = (line: DOMRect, box: DOMRect) => line.width > 0 && line.height > 0 && line.left >= box.left - 0.5 && line.right <= box.right + 0.5 && line.top >= box.top - 0.5 && line.bottom <= box.bottom + 0.5;
      const painted = node.parentElement!.checkVisibility({ opacityProperty: true, visibilityProperty: true });
      if (!painted || !lines.length || !lines.every(line => boxes.every(box => inside(line, box)))) cut.push(node.textContent);
    }
    return measured ? cut.join() : "no text";
  }), "text cut or hidden").toBe("");
}
