import type { Page } from "@playwright/test";
import { expect, test } from "../_helpers/fixtures/readonly-category-test";
import { pageObject } from "../_helpers/fixtures/POMs/pageObject";
import { click, waitForHydration } from "../_helpers/click";

async function deleteWithReason(page: Page) {
  const visible = pageObject(page);
  await click(await waitForHydration(visible.getByRole("button", { name: "Excluir", exact: true }).filter({ visible: true })));
  const dialog = visible.getByRole("dialog");
  await click(dialog.getByRole("button", { name: "Excluir", exact: true }));
  await dialog.getByLabel("Motivo", { exact: true }).fill("Oferta repetida.");
  await click(dialog.getByRole("button", { name: "Excluir", exact: true }));
}

test.describe("Admin Ads", () => {
  test("Jornada: Filtros e navegação de anúncios", async ({
    adminAdsPage,
    userSidebar,
    adminDashboardPage,
    adminUserCredentials,
    authentication,
    adFixture,
    adProfileFixture,
    pausedAdFixture,
    page,
  }) => {
    await test.step("Setup: Login e navegação para página de anúncios", async () => {
      await authentication.login(adminUserCredentials);
      await userSidebar.open();
      await userSidebar.clickAdminPanel();
      await adminDashboardPage.clickViewAds();
      await expect(adminAdsPage.heading).toBeVisible();
    });

    await test.step("Verificar cabeçalhos da tabela de anúncios", async () => {
      await expect.soft(adminAdsPage.adColumnHeader).toBeVisible();
      await expect.soft(adminAdsPage.categoryColumnHeader).toBeVisible();
      await expect.soft(adminAdsPage.advertiserColumnHeader).toBeVisible();
      await expect.soft(adminAdsPage.createdAtColumnHeader).toBeVisible();
      await expect.soft(adminAdsPage.statusColumnHeader).toBeVisible();
    });

    await test.step("Buscar os anúncios pelo nome do anunciante", async () => {
      await adminAdsPage.search(adProfileFixture.title);
      await expect(
        adminAdsPage.getAdLink(adFixture.title),
      ).toBeVisible();
    });

    await test.step("Verificar botões de filtro disponíveis", async () => {
      await expect.soft(adminAdsPage.allFilterButton).toBeVisible();
      await expect.soft(adminAdsPage.activeFilterButton).toBeVisible();
      await expect.soft(adminAdsPage.pausedFilterButton).toBeVisible();
    });

    await test.step("Visualizar anúncios ativos e pausados", async () => {
      const activeAdRow = adminAdsPage.getAdRow(adFixture.title);
      const pausedAdRow = adminAdsPage.getAdRow(pausedAdFixture.title);

      await expect(activeAdRow).toBeVisible();
      await expect(pausedAdRow).toBeVisible();
      await expect.soft(activeAdRow.getByText("Ativo")).toBeVisible();
      await expect.soft(pausedAdRow.getByText("Pausado")).toBeVisible();
    });

    await test.step("Filtrar apenas anúncios ativos", async () => {
      await click(adminAdsPage.activeFilterButton);
      await expect(adminAdsPage.getAdRow(adFixture.title)).toBeVisible();
      await expect(
        adminAdsPage.getAdRow(pausedAdFixture.title),
      ).not.toBeVisible();
    });

    await test.step("Filtrar apenas anúncios pausados", async () => {
      await click(adminAdsPage.pausedFilterButton);
      await expect(adminAdsPage.getAdRow(adFixture.title)).not.toBeVisible();
      await expect(adminAdsPage.getAdRow(pausedAdFixture.title)).toBeVisible();
    });

    await test.step("Restaurar visualização de todos os anúncios", async () => {
      await click(adminAdsPage.allFilterButton);
      await expect(adminAdsPage.getAdRow(adFixture.title)).toBeVisible();
      await expect(adminAdsPage.getAdRow(pausedAdFixture.title)).toBeVisible();
    });

    await test.step("Ler a lista no celular sem rolagem lateral", async () => {
      const desktop = page.viewportSize()!;
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(adminAdsPage.getAdRow(adFixture.title)).toBeVisible();
      await expect.poll(() => pageObject(page).getByRole("table").evaluate(table => table.parentElement!.scrollWidth - table.parentElement!.clientWidth)).toBe(0);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "200%";
      });
      await expect.poll(() => pageObject(page).getByRole("table").evaluate(table => table.parentElement!.scrollWidth - table.parentElement!.clientWidth)).toBe(0);
      await expect.poll(() => adminAdsPage.getAdRow(adFixture.title).getByRole("cell").evaluateAll(cells =>
        Math.min(...cells.map(cell => cell.firstElementChild!.clientWidth / cell.clientWidth)))).toBeGreaterThan(0.75);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      await page.evaluate(() => {
        document.documentElement.style.removeProperty("font-size");
      });
      await page.setViewportSize(desktop);
    });

    await test.step("Navegar para detalhes do anúncio", async () => {
      const adLink = adminAdsPage.getAdLink(adFixture.title);
      await click(adLink);
      await expect(page).toHaveURL(
        `/anuncio/${adFixture.id}/${adFixture.slug}`,
      );
    });

    await test.step("Voltar à busca feita antes de abrir o anúncio", async () => {
      await page.goBack();
      await expect(adminAdsPage.heading).toBeVisible();
      await expect(adminAdsPage.getAdRow(pausedAdFixture.title)).toBeVisible();
      await click(adminAdsPage.getAdLink(adFixture.title));
      await expect(page).toHaveURL(`/anuncio/${adFixture.id}/${adFixture.slug}`);
    });

    await test.step("Excluir o anúncio de outra pessoa e voltar à lista administrativa", async () => {
      await deleteWithReason(page);
      await expect(page).toHaveURL("/admin/anuncios");
      await expect(adminAdsPage.searchInput).toHaveValue("");
      await adminAdsPage.search(adProfileFixture.title);
      await expect(adminAdsPage.getAdRow(pausedAdFixture.title)).toBeVisible();
      await expect(adminAdsPage.getAdRow(adFixture.title)).toBeHidden();
    });

    await test.step("Excluir pelo painel um anúncio que está fora do site", async () => {
      await page.goto(`/admin/anuncios/${pausedAdFixture.id}`);
      await deleteWithReason(page);
      await expect(page).toHaveURL("/admin/anuncios");
      await adminAdsPage.search(adProfileFixture.title);
      await expect(adminAdsPage.getAdRow(pausedAdFixture.title)).toBeHidden();
    });
  });
});
