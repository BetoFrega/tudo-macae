import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { repositoryRoot } from "../../../bin/appPorts";
import { click, waitForHydration } from "../_helpers/click";
import { expectEnlargedTextFits } from "../_helpers/expectEnlargedTextFits";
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

export async function draftPhoto(page: Page, title: string) {
  await pageObject(page).getByLabel("Foto", { exact: true }).setInputFiles(join(repositoryRoot, "tests/e2e/fixtures/profile-photo-gradient-256.png"));
  await expect(pageObject(page).getByRole("img", { name: `Foto de ${title}` })).toBeVisible();
}

/** From the welcome of the approved claim to the saved page. */
export async function publishDraft(page: Page, capture: (name: string) => Promise<void>) {
  await expect(pageObject(page).getByText("Ainda não está na página.")).toBeVisible();
  await expectEnlargedTextFits(page, [320, 390]);
  await click(pageObject(page).getByRole("link", { name: "Revisar e publicar o que escrevi", exact: true }));
  await expect(pageObject(page).getByText("Preenchemos com o que você escreveu antes do pedido.")).toBeVisible();
  await capture("06b-editar-com-o-que-escreveu");
  await expectEnlargedTextFits(page, [320, 390]);
  await click(pageObject(page).getByRole("button", { name: /^Salvar/u }));
  await expect(pageObject(page).getByRole("link", { name: "Ver página", exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(pageObject(page).getByRole("link", { name: "Mandar o link pelo WhatsApp", exact: true })).toHaveAttribute("href", /^https:\/\/wa\.me\/\?text=Conhe%C3%A7a/u);
  await capture("06c-pagina-publicada");
  await expectEnlargedTextFits(page, [320, 390]);
}
