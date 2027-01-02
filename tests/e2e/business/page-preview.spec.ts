import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Browser, Page, TestInfo } from "@playwright/test";
import { repositoryRoot } from "../../../bin/appPorts";
import { playwrightTarget } from "../../../bin/playwrightTarget";
import { deleteUser, loginUser, registerTestUser } from "../_helpers/auth/helpers/authentication";
import { e2eRenderer } from "../../../bin/e2eStack";
import { expect, test } from "../_helpers/fixtures";
import { click, waitForHydration } from "../_helpers/click";
import { setLocalFlag } from "../_helpers/flagship";
import { expectEnlargedTextFits } from "../_helpers/expectEnlargedTextFits";
import { pageObject } from "../_helpers/fixtures/POMs/pageObject";
import { createClaimableProfileFixture } from "../_helpers/advertiser-profile/profileFixtures";
import { createCategoryThroughApp } from "../_helpers/categories/createCategoryThroughApp";
import { deleteCategoryFixture } from "../_helpers/categories/fixtureStore";
import { deleteProfileFixture } from "../../_helpers/auth/db/deleteFixtureDocuments";
import { makeRandomString } from "../../_helpers/makeRandomString";

test.skip(e2eRenderer() !== "vinext", "The page preview flag is read only through the web Worker's Flagship binding.");

// What is left of a 390x844 phone above its open keyboard.
const aboveKeyboard = { width: 390, height: 508 };
const phone = { width: 390, height: 844 };

async function capture(page: Page, testInfo: TestInfo, name: string) {
  const directory = testInfo.outputPath("journey");
  mkdirSync(directory, { recursive: true });
  await page.screenshot({ path: `${directory}/${name}.png`, animations: "disabled" });
}

async function setTextSize(page: Page, size: string) {
  await page.evaluate(fontSize => document.documentElement.style.fontSize = fontSize, size);
}

async function expectContinueAboveKeyboard(page: Page, type = async () => {}) {
  await setTextSize(page, "130%");
  // Buttons animate their size, and a person's text is already large when the keyboard opens.
  await page.waitForFunction(() => document.getAnimations().length === 0);
  await page.setViewportSize(aboveKeyboard);
  await type();
  await expect(pageObject(page).getByRole("button", { name: "Continuar", exact: true })).toBeInViewport({ ratio: 1 });
  await setTextSize(page, "100%");
  await page.setViewportSize(phone);
}

async function expectAdministratorToAnswerRequest(browser: Browser, text: string, businessName: string, categoryId: string, testInfo: TestInfo) {
  const administrator = await registerTestUser({ claims: { admin: true } });
  const context = await browser.newContext({ baseURL: playwrightTarget().origin, viewport: phone });
  try {
    const page = await context.newPage();
    await loginUser(page, administrator);
    await page.goto("/admin/categorias");
    const request = pageObject(page).getByRole("listitem").filter({ hasText: text });
    await expect(request.getByRole("link", { name: businessName })).toBeVisible();
    await expectEnlargedTextFits(page, [320, 390]);
    await request.scrollIntoViewIfNeeded();
    await capture(page, testInfo, "15-admin-pedido");
    const create = request.getByText("Criar o tipo", { exact: true });
    await click(create);
    await click(request.getByText("Usar um tipo que existe", { exact: true }));
    await expectEnlargedTextFits(page, [320, 390]);
    await capture(page, testInfo, "16-admin-decidir");
    await request.getByLabel("Categoria").selectOption(categoryId);
    const decide = request.getByRole("button", { name: "Criar e mudar a página" });
    await waitForHydration(decide);
    await click(decide);
    await expect(request).toHaveCount(0);
  }
  finally {
    await context.close();
    await deleteUser(administrator.uid);
  }
}

const offerText = "Bolos caseiros por encomenda para festas, com entrega no Centro e nos Cavaleiros de terça a sábado.";

/** The card cuts what does not fit, which leaves the page width unchanged. */
async function expectWholeInFormingPage(page: Page, text: string) {
  const line = pageObject(page).getByRole("region", { name: "Prévia da sua página" }).getByText(text, { exact: true });
  await expect.poll(() => line.evaluate(({ scrollWidth, clientWidth, scrollHeight, clientHeight }) => [scrollWidth - clientWidth, scrollHeight - clientHeight])).toEqual([0, 0]);
}

/** The dialog floats over the page, so the width of the page says nothing about it. */
async function expectAccountFormReachable(page: Page) {
  const dialog = pageObject(page).getByRole("dialog");
  await expect.poll(() => dialog.evaluate((panel) => {
    const { left, right, top, bottom } = panel.getBoundingClientRect();
    const outside = [...panel.querySelectorAll("a, button, h2, input, label, p")].filter((element) => {
      const box = element.getBoundingClientRect();
      return box.left < left || box.right > right;
    });
    return { outside: outside.map(element => element.textContent), sideways: panel.scrollWidth - panel.clientWidth, beyondScreen: top < 0 || bottom > innerHeight };
  })).toEqual({ outside: [], sideways: 0, beyondScreen: false });
  const lastControl = dialog.getByRole("button", { name: "Já tem conta? Fazer login" });
  await lastControl.scrollIntoViewIfNeeded();
  await expect(lastControl).toBeInViewport({ ratio: 1 });
}

const previewFlags = ["business-page-preview", "business-type-request"];
test.beforeAll(() => previewFlags.forEach(flag => setLocalFlag(flag, "on")));
test.afterAll(() => previewFlags.forEach(flag => setLocalFlag(flag, "off")));

test("visitante monta a página em quatro perguntas, cria a conta e publica sem digitar de novo (TDM-011 v1, TDM-050 v1, TDM-051 v1, TDM-071 v2, TDM-072 v1, TDM-073 v1, TDM-074 v1, TDM-076 v1)", async ({
  page, browser, unregisteredCredentials, registrationPage, categoryFixture,
}, testInfo) => {
  // The digits do not break by themselves, so every screen that shows the name has to break them.
  const title = `Bolos da Ana ${makeRandomString()} 1234567890123`;
  const sent: string[] = [];
  // The site suggests a type by its name, and what this person sells are sweets.
  const suffix = makeRandomString().toLowerCase();
  const food = await createCategoryThroughApp(browser,
    { name: `Comida ${suffix}`, slug: `comida-${suffix}`, order: 1, isActive: true },
    { name: "Doces", slug: `doces-${suffix}`, order: 1, isActive: true });
  // A page without an owner that the person could take for theirs.
  const ownerless = await createClaimableProfileFixture({
    title,
    description: "Bolos no Centro.",
    contacts: [{ number: "2227725555", isWhatsapp: false }],
    activityAreas: [{ categoryId: categoryFixture.category.id, subcategoryId: categoryFixture.subcategory.id }],
    sourceUrl: "https://example.com/bolos",
  });
  page.on("request", request => sent.push(`${request.url()} ${request.postData() ?? ""}`));
  await page.setViewportSize(phone);
  await page.goto("/negocios");
  const cta = pageObject(page).getByRole("banner").getByRole("button", { name: "Cadastrar negócio ou serviço", exact: true }).filter({ visible: true });
  await waitForHydration(cta);
  await click(cta);

  const name = pageObject(page).getByLabel("Qual é o nome do seu negócio, ou o seu?");
  await waitForHydration(name);
  await expect(page).toHaveURL(/\/crie-sua-pagina\?entrada=navigation$/u);
  await capture(page, testInfo, "01-nome");
  await name.focus();
  await expectContinueAboveKeyboard(page, () => name.pressSequentially(title));
  await page.keyboard.press("Enter");

  const whatsapp = pageObject(page).getByLabel("Qual é o seu WhatsApp?");
  await expect(whatsapp).toBeFocused();
  await expectEnlargedTextFits(page, [320, 390, 768, 1024], () => expectWholeInFormingPage(page, title));
  await whatsapp.fill("998887777");
  await page.keyboard.press("Enter");
  await capture(page, testInfo, "02-whatsapp-sem-ddd");
  await expectContinueAboveKeyboard(page);
  await click(pageObject(page).getByRole("button", { name: "Usar o 22, de Macaé" }));
  await expect(whatsapp).toHaveValue("(22) 99888-7777");
  await page.keyboard.press("Enter");

  const offer = pageObject(page).getByLabel("O que você vende ou faz?");
  await expect(offer).toBeFocused();
  await offer.fill(offerText);
  await expectContinueAboveKeyboard(page);
  await capture(page, testInfo, "03-o-que-faz");
  await click(pageObject(page).getByRole("button", { name: "Continuar", exact: true }));

  await expect(pageObject(page).getByRole("heading", { name: "Quer pôr uma foto?" })).toBeFocused();
  await expectEnlargedTextFits(page, [320, 390, 768, 1024], () => expectWholeInFormingPage(page, offerText));
  await capture(page, testInfo, "04-foto");
  await click(pageObject(page).getByRole("button", { name: "Pular", exact: true }));

  const ready = pageObject(page).getByRole("heading", { name: "Esta é a sua página", exact: true });
  await expect(ready).toBeFocused();
  await expect(pageObject(page).getByText("Administrado pelo negócio")).toHaveCount(0);
  await capture(page, testInfo, "05-pagina-pronta");
  await expectEnlargedTextFits(page, [320, 390]);
  await click(pageObject(page).getByRole("tab", { name: "No WhatsApp", exact: true }));
  const linkImage = pageObject(page).getByRole("img", { name: "Imagem do Tudo Macaé", exact: true });
  await expect.poll(() => linkImage.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await capture(page, testInfo, "06-no-whatsapp-sem-foto");
  await click(pageObject(page).getByRole("button", { name: "Pôr minha foto", exact: true }));
  await pageObject(page).getByLabel("Foto", { exact: true }).setInputFiles(join(repositoryRoot, "tests/e2e/fixtures/profile-photo-gradient-256.png"));
  await expect(pageObject(page).getByRole("button", { name: "Tirar esta foto" })).toBeVisible();
  await capture(page, testInfo, "07-foto-escolhida");
  await click(pageObject(page).getByRole("button", { name: "Continuar", exact: true }));
  await expect(ready).toBeFocused();

  await page.reload();
  await waitForHydration(pageObject(page).getByRole("tab", { name: "A página", exact: true }));
  await expect(pageObject(page).getByRole("heading", { name: title, exact: true })).toBeVisible();
  await expect(pageObject(page).getByRole("img", { name: `Foto de ${title}` })).toBeVisible();
  await capture(page, testInfo, "08-pagina-com-foto-apos-recarregar");
  await click(pageObject(page).getByRole("button", { name: "Gostei, quero publicar grátis" }));
  await expect(pageObject(page).getByRole("heading", { name: "Falta pouco para publicar" })).toBeFocused();
  await capture(page, testInfo, "09-o-que-falta");
  expect(sent.filter(request => /Bolos|998887777|caseiros/u.test(request))).toEqual([]);

  await click(pageObject(page).getByRole("button", { name: "Criar a conta ou entrar" }));
  await expect(pageObject(page).getByRole("dialog").getByText("Crie uma conta para cadastrar seu negócio.")).toBeVisible();
  await capture(page, testInfo, "10-criar-conta");
  await expectEnlargedTextFits(page, [320, 390], () => expectAccountFormReachable(page));
  await registrationPage.register(unregisteredCredentials.email, unregisteredCredentials.password);
  const suggestion = pageObject(page).getByRole("radio", { name: "Doces" });
  await waitForHydration(suggestion);
  await expect(pageObject(page).getByRole("dialog", { includeHidden: true })).toHaveCount(0);
  await expect(suggestion).not.toBeChecked();
  await capture(page, testInfo, "11-tipo-sugerido");
  await expectEnlargedTextFits(page, [320, 390]);
  await suggestion.check();
  const requestedType = `bolos de pote ${suffix}`;
  const typeRequest = pageObject(page).getByLabel("Não achou o seu tipo? Diga qual é (opcional)");
  await typeRequest.fill(requestedType);
  await capture(page, testInfo, "11b-pedido-de-tipo");
  const warning = pageObject(page).getByRole("heading", { name: "Este negócio já tem página aqui?" });
  await expect(warning).toHaveCount(0);
  expect(sent.filter(request => /Bolos|998887777|caseiros/u.test(request))).toEqual([]);
  await click(pageObject(page).getByRole("button", { name: "Publicar minha página" }));
  await expect(pageObject(page).getByText("Antes de publicar, diga se a página que já existe é a sua.")).toBeInViewport();
  await capture(page, testInfo, "12-aviso-ao-publicar");
  await click(pageObject(page).getByRole("button", { name: "Não é o meu, continuar" }));
  await expect(warning).toHaveCount(0);
  await click(pageObject(page).getByRole("button", { name: "Publicar minha página" }));

  await expect(page).toHaveURL(/\/minha-conta\/perfis\/[^/]+\/concluido\?origem=previa$/u);
  await expect(pageObject(page).getByRole("heading", { name: "Sua página está no ar" })).toBeFocused();
  await expect(pageObject(page).getByRole("link", { name: "Mandar o link pelo WhatsApp" })).toHaveAttribute("href", /^https:\/\/wa\.me\/\?text=Conhe%C3%A7a%20/u);
  // The router keeps the questions mounted and hidden; the header must have its button back.
  await expect(cta).toBeVisible();
  await capture(page, testInfo, "13-no-ar");
  await expectEnlargedTextFits(page, [320, 390]);
  await click(pageObject(page).getByRole("link", { name: "Ver minha página", exact: true }));
  await expect(pageObject(page).getByRole("link", { name: "Chamar no WhatsApp (22) 99888-7777", exact: true })).toBeVisible();
  await expect(pageObject(page).getByRole("main").getByText(offerText, { exact: true })).toBeVisible();
  await expect(pageObject(page).getByRole("img", { name: title, exact: true })).toBeVisible();
  await capture(page, testInfo, "14-pagina-publica");
  const publicPage = page.url();

  await page.goto("/crie-sua-pagina");
  await waitForHydration(name);
  await expect(name).toHaveValue("");
  await expectAdministratorToAnswerRequest(browser, requestedType, title, food.categoryId, testInfo);
  await page.goto(publicPage);
  await expect(pageObject(page).getByRole("main")).toContainText(requestedType);
  await capture(page, testInfo, "17-pagina-com-tipo-novo");
  await deleteProfileFixture(ownerless.id);
  await deleteCategoryFixture({ id: food.categoryId });
});

test("quem cadastra ou edita um negócio pede um tipo que a lista não tem (TDM-074 v1, TDM-076 v1)", async ({
  page, userCredentials, authentication, profilePage,
}, testInfo) => {
  const title = `Passeios da Tainá ${makeRandomString()}`;
  const requestedType = `passeio de barco ${makeRandomString().toLowerCase()}`;
  await page.setViewportSize(phone);
  await authentication.login(userCredentials);
  await page.goto("/minha-conta/perfis/novo");
  await waitForHydration(profilePage.titleInput);
  await profilePage.fillProfileTitle(title);
  await profilePage.contactAt(0).fill("22999999992");
  await profilePage.identityTypeChoice("Um negócio").check();
  const field = pageObject(page).getByLabel("Não achou o seu tipo? Diga qual é (opcional)");
  await field.fill(requestedType);
  await expectEnlargedTextFits(page, [320, 390]);
  await field.scrollIntoViewIfNeeded();
  await capture(page, testInfo, "18-cadastro-pedido");
  await profilePage.submit();
  await expect(page).toHaveURL(/\/minha-conta\/perfis$/);

  const card = pageObject(page).getByRole("article", { name: title });
  await click(card.getByRole("link", { name: /^(Editar|Completar cadastro):/u }));
  await expect(profilePage.editHeading).toBeVisible();
  await expect(field).toHaveValue("");
  await field.scrollIntoViewIfNeeded();
  await capture(page, testInfo, "19-edicao-pedido");
});
