import { expect, type Page } from "@playwright/test";
import { pageObject } from "./fixtures/POMs/pageObject";

/** Opened by keyboard, the list shows every option's whole name inside the screen; Escape gives the focus back to the field. */
export async function expectSelectListFits(page: Page, name: string, width: number) {
  const field = pageObject(page).getByRole("combobox", { name, exact: true });
  await field.focus();
  await page.keyboard.press("Enter");
  const list = pageObject(page).getByRole("listbox");
  await expect(list).toBeVisible();
  await expect(list.getByRole("option").first()).toBeVisible();
  // Text cut by the list still has its own boxes, outside the painted area.
  await expect.poll(() => list.evaluate((element, screen) => {
    const box = element.getBoundingClientRect();
    if (box.left < 0 || box.right > screen) return "list";
    return [...element.querySelectorAll("[role=option]")].filter((option) => {
      const text = document.createRange();
      text.selectNodeContents(option);
      return [...text.getClientRects()].some(line => line.left < box.left || line.right > box.right);
    }).map(option => option.textContent).join();
  }, width), `${name} list at ${width}px`).toBe("");
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(field).toBeFocused();
}
