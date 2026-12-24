import { expect, test } from "../_helpers/fixtures/readonly-category-test";
import { pageObject } from "../_helpers/fixtures/POMs/pageObject";
import { createProfileFixture } from "../_helpers/advertiser-profile/profileFixtures";
import { makeRandomString } from "../../_helpers/makeRandomString";
import { click, waitForHydration } from "../_helpers/click";
import { slugify } from "@tudomacae/text-normalization/slugify";

// The card's title and status must reflow without hiding its actions.
test("Meus negócios reflows long content and keeps catalogue and edit actions keyboard accessible", async ({
  page, authentication, userCredentials, adProfileFixture,
}) => {
  const longTitle = `Ateliê ${makeRandomString()} ${"MóveisSobMedida".repeat(8)}`.slice(0, 100);
  const incompleteId = await createProfileFixture(userCredentials, {
    title: longTitle,
    description: "Peças sob medida para sua casa.\nAtendimento em Macaé.",
    contacts: [],
    activityAreas: [],
  });
  await authentication.login(userCredentials);
  await page.goto("/minha-conta/perfis");
  const surface = pageObject(page);
  await expect(surface.getByRole("main")).toHaveCount(1);
  const completeCard = surface.getByRole("article", { name: adProfileFixture.title, exact: true }).filter({ visible: true });
  const incompleteCard = surface.getByRole("article", { name: longTitle, exact: true }).filter({ visible: true });
  const createLink = surface.getByRole("link", { name: "Criar negócio", exact: true }).filter({ visible: true });
  const completeLink = incompleteCard.getByRole("link", { name: `Completar cadastro: ${longTitle}`, exact: true });
  const publicLink = completeCard.getByRole("link", { name: `Ver negócio: ${adProfileFixture.title}`, exact: true });
  await expect(completeCard.getByText("Visível no catálogo", { exact: true })).toBeVisible();
  await expect(incompleteCard.getByRole("heading", { name: longTitle, level: 2, exact: true })).toBeVisible();
  await expect(completeLink).toHaveAttribute("href", `/minha-conta/perfis/${incompleteId}/editar`);
  await expect(incompleteCard.getByRole("link", { name: /^Ver negócio:/ })).toHaveCount(0);
  for (const width of [1280, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    for (const link of [createLink, publicLink, completeLink]) {
      const box = await link.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.height).toBeGreaterThanOrEqual(44);
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    }
    await page.screenshot({ path: test.info().outputPath(`profiles-${width}.png`), fullPage: true });
  }
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  for (const card of [completeCard, incompleteCard]) {
    await expect.poll(() => card.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  }
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "";
  });
  await waitForHydration(publicLink);
  await publicLink.focus();
  await page.keyboard.press("Tab");
  await expect(completeCard.getByRole("link", { name: `Editar: ${adProfileFixture.title}`, exact: true })).toBeFocused();
  await completeLink.focus();
  await expect(completeLink).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/minha-conta/perfis/${incompleteId}/editar$`));
  await expect(surface.getByRole("main")).toHaveCount(1);
});

test("Meus negócios empty state keeps the create action available on mobile", async ({ page, authentication, userCredentials }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await authentication.login(userCredentials);
  await page.goto("/minha-conta/perfis");
  const surface = pageObject(page);
  await expect(surface.getByRole("main")).toHaveCount(1);
  await expect(surface.getByText("Você ainda não tem nenhum cadastro. Crie seu negócio ou perfil pessoal para publicar anúncios.", { exact: true }).filter({ visible: true })).toBeVisible();
  const createLink = surface.getByRole("link", { name: "Criar negócio", exact: true }).filter({ visible: true });
  await expect(createLink).toHaveAttribute("href", "/minha-conta/perfis/novo");
  await page.screenshot({ path: test.info().outputPath("profiles-empty-mobile.png"), fullPage: true });
  await waitForHydration(createLink);
  await createLink.focus();
  await expect(createLink).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/minha-conta\/perfis\/novo$/);
  await expect(surface.getByRole("main")).toHaveCount(1);
  const title = `Perfil próprio ${makeRandomString()}`;
  const form = surface.locator("form").filter({ visible: true });
  await form.getByLabel("Nome").fill(title);
  await form.getByRole("radio", { name: "Um negócio", exact: true }).check();
  await click(form.getByRole("button", { name: "Salvar cadastro", exact: true }));
  await expect(page).toHaveURL(/\/minha-conta\/perfis$/);
  const card = surface.getByRole("article", { name: title, exact: true }).filter({ visible: true });
  await expect(card.getByRole("heading", { name: title, level: 2, exact: true })).toBeVisible();
  const completeLink = card.getByRole("link", { name: `Completar cadastro: ${title}`, exact: true });
  await completeLink.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/minha-conta\/perfis\/[^/]+\/editar$/);
  await expect(surface.getByLabel("Nome").filter({ visible: true })).toHaveValue(title);
});

// One journey: trashing and restoring change the same profile, ad and public pages in sequence.
test("Meus negócios moves a profile with its ads to the trash and restores both", async ({
  page, authentication, userCredentials, adProfileFixture, adFixture,
}) => {
  const title = adProfileFixture.title;
  const businessPath = `/negocio/${adProfileFixture.id}/${slugify(title)}`;
  const adPath = `/anuncio/${adFixture.id}/${adFixture.slug}`;
  const surface = pageObject(page);
  const notFound = surface.getByRole("heading", { name: "Página não encontrada", exact: true }).filter({ visible: true });
  await authentication.login(userCredentials);
  await page.goto("/minha-conta/perfis");
  // The trash lists the same title as a level-3 card; the active list's card has the level-2 heading.
  const card = surface.getByRole("article", { name: title, exact: true }).filter({ visible: true, has: surface.getByRole("heading", { name: title, level: 2, exact: true }) });
  const trash = surface.getByRole("region", { name: "Lixeira", exact: true });

  await test.step("the titular trashes the profile", async () => {
    await click(card.getByRole("button", { name: `Apagar perfil: ${title}`, exact: true }));
    const dialog = surface.getByRole("dialog", { name: `Apagar “${title}”?`, exact: true });
    await expect(dialog).toContainText("ficam na lixeira por 30 dias");
    await dialog.evaluate(element => Promise.all(element.getAnimations({ subtree: true }).map(animation => animation.finished)));
    await page.screenshot({ path: test.info().outputPath("01-confirmar-apagar.png") });
    await click(dialog.getByRole("button", { name: "Apagar perfil", exact: true }));
    await expect(dialog).toHaveCount(0);
    await expect(card).toHaveCount(0);
    const trashed = trash.getByRole("article", { name: title, exact: true });
    await expect(trashed).toContainText(/Apagado de vez em \d{2}\/\d{2}\/\d{4}/u);
    await page.screenshot({ path: test.info().outputPath("02-lixeira.png"), fullPage: true });
  });

  await test.step("the profile and its ad leave the site", async () => {
    await page.goto(businessPath);
    await expect(notFound).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("03-negocio-fora-do-site.png") });
    await page.goto(adPath);
    await expect(surface.getByRole("heading", { name: "Anúncio não encontrado", level: 1, exact: true }).filter({ visible: true })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("04-anuncio-fora-do-site.png") });
  });

  await test.step("restoring brings both back", async () => {
    await page.goto("/minha-conta/perfis");
    await click(trash.getByRole("button", { name: `Restaurar perfil: ${title}`, exact: true }));
    await expect(card).toBeVisible();
    await expect(trash).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("05-restaurado.png"), fullPage: true });
    await page.goto(adPath);
    await expect(surface.getByRole("heading", { name: adFixture.title, level: 1, exact: true }).filter({ visible: true })).toBeVisible();
    await page.goto(businessPath);
    await expect(surface.getByRole("heading", { name: title, level: 1, exact: true }).filter({ visible: true })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("06-negocio-de-volta.png") });
  });
});
