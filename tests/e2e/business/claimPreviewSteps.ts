import { join } from "node:path";
import { expect, type Browser, type Page } from "@playwright/test";
import { repositoryRoot } from "../../../bin/appPorts";
import { businessCanonicalPath } from "@tudomacae/advertiser-identity/businessPresentation";
import { click, waitForHydration } from "../_helpers/click";
import { expectEnlargedTextFits } from "../_helpers/expectEnlargedTextFits";
import { setLocalFlag } from "../_helpers/flagship";
import { scriptReply } from "../_helpers/siteSearch";
import { pageObject } from "../_helpers/fixtures/POMs/pageObject";

export async function findOwnPage(page: Page, title: string) {
  await page.goto("/esta-pagina-e-sua");
  await pageObject(page).getByLabel("Nome do negócio").fill(title);
  await click(pageObject(page).getByRole("button", { name: "Procurar", exact: true }));
  await click(pageObject(page).getByRole("link", { name: title, exact: true }));
}

/** The site search answered with the page of one Business, and its invitation to the owner. */
export async function searchSiteFor(page: Page, business: { id: string; title: string }) {
  await scriptReply(business.title, {
    status: 200,
    body: { durationMs: 20, chunks: [{ key: `https://www.tudomacae.com.br${businessCanonicalPath(business)}`, title: business.title, text: "Página do negócio." }] },
  });
  await page.goto(`/busca?q=${encodeURIComponent(business.title)}`);
  const results = pageObject(page).getByRole("region", { name: `1 resultado para ${business.title}` });
  await expect(results).toBeVisible();
  await expectEnlargedTextFits(page, [390]);
  return results.getByRole("link", { name: `É seu? Veja como pode ficar: ${business.title}`, exact: true });
}

export async function expectNoInvitationInSiteSearch(page: Page, business: { id: string; title: string }) {
  setLocalFlag("business-claim-preview", "on");
  await expect(await searchSiteFor(page, business)).toHaveCount(0);
  setLocalFlag("business-claim-preview", "off");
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

export async function fillRequest(page: Page, name: string) {
  await waitForHydration(pageObject(page).getByLabel("Seu nome"));
  await pageObject(page).getByLabel("Seu nome").fill(name);
  await pageObject(page).getByLabel("Pelo CNPJ do negócio").check();
  await pageObject(page).getByLabel("CNPJ do negócio", { exact: true }).fill("11.222.333/0001-81");
}

/** Opens the request form of the same account in a second browser that keeps another draft. Returns how to send it: it meets the request already under review, and its draft stays out of it. */
export async function openRequestElsewhere(browser: Browser, page: Page, publicPath: string) {
  const elsewhere = await browser.newContext({ storageState: await page.context().storageState() });
  const other = await elsewhere.newPage();
  await other.goto(publicPath);
  await click(pageObject(other).getByRole("link", { name: "Assumir esta página", exact: true }));
  await draftDescription(other, "Outro texto, de outro navegador.");
  await click(pageObject(other).getByRole("link", { name: "É minha, quero assumir", exact: true }));
  await fillRequest(other, "Carla Dias");
  return async () => {
    await click(pageObject(other).getByRole("button", { name: "Enviar pedido" }));
    await expect(pageObject(other).getByRole("status").filter({ hasText: "Seu pedido está em análise" })).toBeVisible();
    await expect(pageObject(other).getByText("continua guardado neste aparelho")).toHaveCount(0);
    await other.goto(publicPath);
    await click(pageObject(other).getByRole("link", { name: "Assumir esta página", exact: true }));
    await expect(await openImprovedPage(other)).toHaveValue("Outro texto, de outro navegador.");
    await elsewhere.close();
  };
}

/** From the welcome of the approved claim to the saved page. */
export async function publishDraft(page: Page, publicPath: string, capture: (name: string) => Promise<void>) {
  await expect(pageObject(page).getByText("Ainda não está na página.")).toBeVisible();
  await expectEnlargedTextFits(page, [320, 390]);
  await click(pageObject(page).getByRole("link", { name: "Revisar e publicar o que escrevi", exact: true }));
  await expect(pageObject(page).getByText("Preenchemos com o que você escreveu antes do pedido.")).toBeVisible();
  const published = await page.request.get(publicPath);
  expect(await published.text()).toContain("Pães e cafés no centro de Macaé.");
  expect(await published.text()).not.toContain("Pães de fermentação natural.");
  await capture("06b-editar-com-o-que-escreveu");
  await expectEnlargedTextFits(page, [320, 390]);
  await click(pageObject(page).getByRole("button", { name: /^Salvar/u }));
  await expect(pageObject(page).getByRole("link", { name: "Ver página", exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(pageObject(page).getByRole("link", { name: "Mandar o link pelo WhatsApp", exact: true })).toHaveAttribute("href", /^https:\/\/wa\.me\/\?text=Conhe%C3%A7a/u);
  await capture("06c-pagina-publicada");
  await expectEnlargedTextFits(page, [320, 390]);
}
