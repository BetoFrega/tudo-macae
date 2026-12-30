import { pageObject } from "../_helpers/fixtures/POMs/pageObject";
import { expect } from "@playwright/test";
import { test } from "../_helpers/fixtures/readonly-category-test";
import { click, waitForHydration } from "../_helpers/click";
import { businessCanonicalPath } from "@tudomacae/advertiser-identity/businessPresentation";

test("o dono adiciona um item, o visitante monta a mensagem e o administrador retira o catálogo", async ({ page, browser, request, authentication, userCredentials, adminUserCredentials, adProfileFixture }, testInfo) => {
  const businessId = adProfileFixture.id;
  const management = `/minha-conta/negocios/${businessId}/catalogo`;
  const canonical = businessCanonicalPath(adProfileFixture);
  const visitor = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const publicPage = await visitor.newPage();
  const capture = async (target: typeof page, name: string) => {
    await target.screenshot({ path: testInfo.outputPath(`${name}.png`), fullPage: true });
  };
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await authentication.login(userCredentials);
    await page.goto("/minha-conta/perfis");
    await capture(page, "00-meus-negocios");
    await click(pageObject(page).getByRole("link", { name: `Montar catálogo: ${adProfileFixture.title}`, exact: true }));
    await expect(page).toHaveURL(management);
    await waitForHydration(pageObject(page).getByLabel("Nome do item", { exact: true }));
    await capture(page, "01-dono-sem-itens");
    await pageObject(page).getByLabel("Nome do item", { exact: true }).fill("Bolo de cenoura");
    await pageObject(page).getByLabel("Modalidade de preço", { exact: true }).selectOption("fixed");
    await pageObject(page).getByLabel("Valor em reais", { exact: true }).fill("45,00");
    await click(pageObject(page).getByRole("button", { name: "Adicionar item", exact: true }));
    await expect(pageObject(page).getByRole("status")).toHaveText("Item salvo.");
    await expect(pageObject(page).getByRole("status")).toBeInViewport();
    await capture(page, "02-dono-com-item");

    await publicPage.goto(`${canonical}#catalogo`);
    const add = pageObject(publicPage).getByRole("button", { name: "Adicionar um: Bolo de cenoura", exact: true });
    await waitForHydration(add);
    await click(add);
    await click(add);
    await capture(publicPage, "03-cliente-escolhe");
    await click(pageObject(publicPage).getByRole("button", { name: "Ver mensagem", exact: true }));
    await pageObject(publicPage).getByLabel("Observação (opcional)").fill("Para sábado");
    const send = pageObject(publicPage).getByRole("link", { name: "Enviar pelo WhatsApp", exact: true });
    const href = new URL((await send.getAttribute("href"))!);
    expect(href.hostname).toBe("wa.me");
    expect(href.searchParams.get("text")).toContain("2x Bolo de cenoura");
    expect(href.searchParams.get("text")).toContain("Observação: Para sábado");
    await capture(publicPage, "04-cliente-mensagem");

    await authentication.login(adminUserCredentials);
    await page.goto(management);
    await click(pageObject(page).getByRole("button", { name: "Retirar catálogo da página", exact: true }));
    await expect(pageObject(page).getByRole("button", { name: "Voltar a exibir o catálogo", exact: true })).toBeVisible();
    await publicPage.reload();
    await expect(pageObject(publicPage).getByRole("heading", { name: "Bolo de cenoura", exact: true })).toHaveCount(0);
    expect((await request.get(`/api/negocios/${businessId}/catalogo`)).status()).toBe(404);
  }
  finally {
    await visitor.close();
  }
});
