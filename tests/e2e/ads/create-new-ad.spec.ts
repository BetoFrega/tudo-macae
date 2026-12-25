import { pageObject } from "../_helpers/fixtures/POMs/pageObject";
import { expectEnlargedTextFits } from "../_helpers/expectEnlargedTextFits";
import { expect, test } from "../_helpers/fixtures/readonly-category-test";
import { expectSelectListFits } from "../_helpers/expectSelectListFits";
import { makeRandomString } from "../../_helpers/makeRandomString";

test("Jornada: proprietário publica, edita e exclui anúncio sem foto", async ({ page, verifiedUserCredentials: userCredentials, authentication, header, createAdPage, categoryFixture, adDetailsPage, editAdPage }) => {
  await authentication.login(userCredentials);
  await header.clickCreateAd();

  const adTitle = `Test Ad - ${makeRandomString()}`;
  await createAdPage.fillTitle(adTitle);
  await createAdPage.selectCategory(categoryFixture.category.name);
  await createAdPage.selectSubcategory(categoryFixture.subcategory.name);
  await expectEnlargedTextFits(page, [320, 390], async (width) => {
    for (const name of ["Categoria", "Subcategoria"]) await expectSelectListFits(page, name, width);
  });

  const adText = `This is a test ad description - ${makeRandomString()}`;
  await createAdPage.fillAdText(adText);
  await createAdPage.submit();
  await createAdPage.finishPublication();

  await page.waitForURL(/anuncio\/\w+\/[\w-]+$/);
  await expect(pageObject(page).getByRole("heading", { name: adTitle }).filter({ visible: true })).toBeVisible();

  const adUrl = page.url();
  await test.step("Editar o anúncio publicado", async () => {
    await adDetailsPage.clickEdit();

    const editedAdText = `Anúncio EDITADO para teste. ID: ${makeRandomString()}`;
    await editAdPage.fillAdText(editedAdText);
    await editAdPage.saveChanges();

    await page.waitForURL(/\/anuncio\/[^/]+\/[^/]+$/);
    await expect(
      pageObject(page).getByText(editedAdText).filter({ visible: true }),
    ).toBeVisible();
    await expect(
      pageObject(page).getByText(adText).filter({ visible: true }),
    ).not.toBeVisible();
  });
  await test.step("Abrir a confirmação de exclusão pelo teclado, com texto a 200%, e desistir das três formas", async () => {
    await page.goto("/minha-conta/anuncios");
    const dialog = pageObject(page).getByRole("dialog", { name: "Excluir Anúncio" });
    const menuTrigger = pageObject(page).getByRole("main").getByRole("button", { name: "Abrir menu" });
    const openDialog = async () => {
      await menuTrigger.press("Enter");
      await pageObject(page).getByRole("menuitem", { name: "Excluir" }).press("Enter");
      await expect(dialog).toBeFocused();
    };
    await expectEnlargedTextFits(page, [320, 390], async (width) => {
      await page.setViewportSize({ width, height: 480 });
      await openDialog();
      expect(await dialog.evaluate(element => element.scrollWidth - element.clientWidth), "dialog overflow").toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), "page behind the dialog").toBeLessThanOrEqual(0);
      await expect(dialog.getByRole("heading", { name: "Excluir Anúncio" })).toBeInViewport({ ratio: 1 });
      for (const [key, name] of [["Shift+Tab", "Fechar"], ["Tab", "Cancelar"], ["Tab", "Excluir"]] as const) {
        await page.keyboard.press(key);
        const control = dialog.getByRole("button", { name, exact: true });
        await expect(control).toBeFocused();
        await expect(control).toBeInViewport({ ratio: 1 });
      }
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(menuTrigger).toBeFocused();
      for (const name of ["Cancelar", "Fechar"]) {
        await openDialog();
        await dialog.getByRole("button", { name, exact: true }).press("Enter");
        await expect(dialog).toBeHidden();
        await expect(menuTrigger).toBeFocused();
      }
    });
    await page.goto(adUrl);
  });
  await test.step("Excluir e verificar lista e detalhe removidos", async () => {
    await adDetailsPage.clickDelete();
    await adDetailsPage.confirmDelete();

    // The redirect confirms completion and cache invalidation before absence checks.
    await page.waitForURL("**/minha-conta/anuncios");
    await expect(pageObject(page).getByRole("link", { name: adTitle }).filter({ visible: true })).not.toBeVisible();

    // Verify the deleted ad shows not found
    await page.goto(adUrl);
    await expect(
      pageObject(page).getByText(
        "O anúncio que você está procurando não existe ou foi removido.",
      ).filter({ visible: true }),
    ).toBeVisible();
  });
});
