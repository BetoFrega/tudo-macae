import { expect, type Page } from "@playwright/test";
import { click, waitForHydration } from "../_helpers/click";
import { pageObject } from "../_helpers/fixtures/POMs/pageObject";

export async function findOwnPage(page: Page, title: string) {
  await page.goto("/esta-pagina-e-sua");
  await pageObject(page).getByLabel("Nome do negócio").fill(title);
  await click(pageObject(page).getByRole("button", { name: "Procurar", exact: true }));
  await click(pageObject(page).getByRole("link", { name: title, exact: true }));
}

/** Opens "Como pode ficar" and returns its description field. */
export async function openImprovedPage(page: Page) {
  const improved = pageObject(page).getByRole("tab", { name: "Como pode ficar", exact: true });
  await waitForHydration(improved);
  await click(improved);
  return pageObject(page).getByLabel("Descrição", { exact: true });
}

export async function draftDescription(page: Page, description: string) {
  await (await openImprovedPage(page)).fill(description);
  await expect(pageObject(page).getByRole("status").filter({ hasText: "Guardado neste aparelho." })).toBeVisible();
}
