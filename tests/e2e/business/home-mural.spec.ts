import { e2eRenderer } from "../../../bin/e2eStack";
import { deleteProfileFixture } from "../../_helpers/auth/db/deleteFixtureDocuments";
import { makeRandomString } from "../../_helpers/makeRandomString";
import { listProfileFixtures } from "../_helpers/advertiser-profile/profileFixtures";
import { click, waitForHydration } from "../_helpers/click";
import { expectEnlargedTextFits } from "../_helpers/expectEnlargedTextFits";
import { expect, test } from "../_helpers/fixtures";
import { StoreCategoriesPage } from "../_helpers/categories/POMs/StoreCategoriesPage";
import { pageObject } from "../_helpers/fixtures/POMs/pageObject";
import { setLocalFlag } from "../_helpers/flagship";
import { scriptReply } from "../_helpers/siteSearch";

test.skip(e2eRenderer() !== "vinext", "The home-mural flag is read only through the web Worker's Flagship binding.");
test.use({ viewport: { width: 390, height: 844 } });

test.beforeAll(() => setLocalFlag("home-mural", "on"));
test.afterAll(() => setLocalFlag("home-mural", "off"));

test("quem trabalha em Macaé entra no mural pelo espaço vazio e um morador encontra o negócio", async ({
  page, userCredentials, categoryFixture, browser,
}) => {
  const { category, subcategory } = categoryFixture;
  // A word no other test writes keeps the results to this Business.
  const word = `Bolos${makeRandomString()}`;
  const businessName = `${word} da Ana`;
  const main = pageObject(page).getByRole("main");
  try {
    await test.step("o nome escrito no mural chega preenchido ao cadastro depois do login", async () => {
      await page.goto("/");
      const name = main.getByRole("textbox", { name: "Nome do negócio, ou o seu" });
      await waitForHydration(name);
      await name.fill(businessName);
      await click(main.getByRole("button", { name: "Ver minha página" }));
      const dialog = pageObject(page).getByRole("dialog");
      await click(dialog.getByRole("button", { name: "Já tem conta? Fazer login", exact: true }));
      await dialog.getByLabel("E-mail", { exact: true }).fill(userCredentials.email);
      await dialog.getByLabel("Senha", { exact: true }).fill(userCredentials.password);
      await click(dialog.getByRole("button", { name: "Entrar", exact: true }));
      await expect(pageObject(page).getByLabel("Nome do negócio", { exact: true })).toHaveValue(businessName);
    });

    await test.step("o negócio criado entra no mural sem esperar o cache", async () => {
      await pageObject(page).getByRole("textbox", { name: "Número de contato 1" }).fill("22988887777");
      await pageObject(page).getByLabel("Categoria da área de atuação", { exact: true }).selectOption(category.id);
      await pageObject(page).getByLabel("Subcategoria da área de atuação", { exact: true }).selectOption(subcategory.id);
      await click(pageObject(page).getByRole("button", { name: "Adicionar área", exact: true }));
      await click(pageObject(page).getByRole("button", { name: "Criar negócio", exact: true }));
      await expect(page).toHaveURL(/\/concluido$/u);
    });

    const visitor = await browser.newContext({ viewport: { width: 390, height: 844 } });
    try {
      const visit = await visitor.newPage();
      const mural = pageObject(visit).getByRole("main");
      const field = mural.getByRole("searchbox", { name: "O que você precisa em Macaé?" });
      const plate = mural.getByRole("link", { name: businessName, exact: true });
      const status = mural.getByRole("status");

      await test.step("a busca sem resultado e sem tipo próximo leva aos tipos com mais negócios e o foco vai para o resultado", async () => {
        await visit.goto(`/?categoria=${category.id}`);
        await expect(plate).toBeInViewport();
        await waitForHydration(field);
        await field.pressSequentially("chuveiro");
        await expect(status).toHaveText("Nenhum negócio encontrado. Veja outros tipos de negócio.");
        await expect(visit).toHaveURL(new RegExp(`busca=chuveiro&categoria=${category.id}$`, "u"));
        await expect(mural.getByRole("heading", { name: "Tipos com mais negócios", exact: true })).toBeVisible();
        await click(mural.getByRole("link", { name: new RegExp(`${subcategory.name}.*${businessName}`, "u") }));
        await expect(mural.getByRole("heading", { name: `1 negócio em ${subcategory.name}` })).toBeFocused();
        await expect(field).toHaveValue("");
      });

      await test.step("quem volta da página do negócio encontra o mesmo tipo, e Voltar desfaz uma etapa por vez", async () => {
        await click(plate);
        await expect(pageObject(visit).getByRole("heading", { name: businessName, level: 1 })).toBeVisible();
        await visit.goBack();
        await expect(mural.getByRole("heading", { name: `1 negócio em ${subcategory.name}` })).toBeVisible();
        await visit.goBack();
        await expect(field).toHaveValue("chuveiro");
        await expect(mural.getByRole("heading", { name: "Nenhum negócio para “chuveiro”" })).toBeVisible();
        await visit.goBack();
        await expect(field).toHaveValue("");
        await expect(plate).toBeVisible();
        await expectEnlargedTextFits(visit, [320, 390]);
      });

      await test.step("a busca que um tipo resolve oferece esse tipo como próximo", async () => {
        const need = `dor${makeRandomString()}`;
        const path = `/categoria/${category.id}/categoria/${subcategory.id}/subcategoria`;
        await scriptReply(need, { status: 200, body: { chunks: [{ key: `https://www.tudomacae.com.br${path}`, title: subcategory.name, text: "" }] } });
        await visit.goto(`/?busca=${need}`);
        await expect(mural.getByRole("heading", { name: "Tipos próximos", exact: true })).toBeVisible();
        await waitForHydration(field);
        await click(mural.getByRole("link", { name: new RegExp(`${subcategory.name}.*${businessName}`, "u") }));
        await expect(visit).toHaveURL(new RegExp(`categoria=${category.id}&subcategoria=${subcategory.id}$`, "u"));
        await expect(mural.getByRole("heading", { name: `1 negócio em ${subcategory.name}` })).toBeFocused();
      });

      await test.step("o menu de classificados chega à lista completa de categorias", async () => {
        const categories = new StoreCategoriesPage(visit);
        await visit.setViewportSize({ width: 1280, height: 800 });
        await visit.goto("/negocios");
        await categories.clickAllClassifieds();
        await categories.clickHomepageCategory(category.name);
        await expect(categories.getHeading(category.name)).toBeVisible();
      });
    }
    finally {
      await visitor.close();
    }
  }
  finally {
    await Promise.all((await listProfileFixtures(userCredentials)).map(profile => deleteProfileFixture(profile.id)));
  }
});
