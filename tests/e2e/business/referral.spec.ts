import { mkdirSync, writeFileSync } from "node:fs";
import type { Page, TestInfo } from "@playwright/test";
import { e2eRenderer } from "../../../bin/e2eStack";
import { expect, test } from "../_helpers/fixtures";
import { click, waitForHydration } from "../_helpers/click";
import { setLocalFlag } from "../_helpers/flagship";
import { pageObject } from "../_helpers/fixtures/POMs/pageObject";
import { createAdFixture } from "../_helpers/ads/createAdFixture";
import { createProfileFixture, listProfileFixtures } from "../_helpers/advertiser-profile/profileFixtures";
import { deleteProfileFixture } from "../../_helpers/auth/db/deleteFixtureDocuments";
import { makeRandomString } from "../../_helpers/makeRandomString";
import { businessCanonicalPath } from "@tudomacae/advertiser-identity/businessPresentation";
import type { AdvertiserProfileData } from "@tudomacae/advertiser-identity/model";
import { loginUser } from "../_helpers/auth/helpers/authentication";
import { showOfferNoticeMail, signUpAcceptingOffersAndFavorite } from "../_helpers/business/offerNotice";

test.skip(e2eRenderer() !== "vinext", "The business-referral-program flag is read only through the web Worker's Flagship binding.");
test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

test.beforeAll(() => {
  setLocalFlag("business-referral-program", "on");
  setLocalFlag("business-points-store", "on");
});
test.afterAll(() => {
  setLocalFlag("business-referral-program", "off");
  setLocalFlag("business-points-store", "off");
});

async function capture(page: Page, testInfo: TestInfo, name: string) {
  const directory = testInfo.outputPath("journey");
  mkdirSync(directory, { recursive: true });
  const path = `${directory}/${name}.png`;
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path, fullPage: true });
  await testInfo.attach(name, { path, contentType: "image/png" });
}

test("visitante chega pelo convite de um negócio, cria o seu e recebe o próximo passo com os pontos de boas-vindas", async ({
  page, authentication, userCredentials, verifiedUserCredentials, categoryFixture,
}, testInfo) => {
  const area = { categoryId: categoryFixture.category.id, subcategoryId: categoryFixture.subcategory.id };
  const referrerId = await createProfileFixture(verifiedUserCredentials, {
    title: `Trilhas ${makeRandomString()}`, description: "Guia de trilhas.", contacts: [{ number: "22999990000", isWhatsapp: true }], activityAreas: [area],
  });
  const created: string[] = [];
  try {
    await test.step("o convite guarda a indicação no navegador", async () => {
      await page.goto(`/negocios?indicacao=${referrerId}&utm_source=whatsapp&utm_medium=indicacao&utm_campaign=convite-negocio`);
      await expect(pageObject(page).getByRole("main")).toBeVisible();
      expect((await page.context().cookies()).find(cookie => cookie.name === "indicacao")).toMatchObject({ value: referrerId, httpOnly: true });
      await capture(page, testInfo, "00-visitante-chega-pelo-convite");
    });

    const businessName = `Bolos ${makeRandomString()}`;
    await test.step("o negócio criado pela pessoa indicada vê 2 de 5 passos e 10 pontos", async () => {
      await authentication.login(userCredentials);
      await page.goto("/minha-conta/perfis/novo?origem=catalogo");
      await waitForHydration(pageObject(page).getByLabel("Nome do negócio", { exact: true }));
      await pageObject(page).getByLabel("Nome do negócio", { exact: true }).fill(businessName);
      await pageObject(page).getByRole("textbox", { name: "Número de contato 1" }).fill("22988887777");
      await pageObject(page).getByRole("checkbox", { name: "WhatsApp para contato 1" }).check();
      await capture(page, testInfo, "01-pessoa-indicada-cria-a-pagina");
      await click(pageObject(page).getByRole("button", { name: "Criar negócio", exact: true }));
      await expect(page).toHaveURL(/\/minha-conta\/perfis\/[^/]+\/concluido$/u);
      created.push(...(await listProfileFixtures(userCredentials)).map(profile => profile.id));

      const progress = pageObject(page).getByRole("region", { name: `Próximos passos de ${businessName}` });
      await expect(progress.getByRole("progressbar", { name: "Passos concluídos" })).toHaveAttribute("aria-valuetext", "2 de 5");
      await expect(progress.getByText("10 pontos", { exact: true })).toBeVisible();
      await expect(progress.getByRole("link", { name: "Publicar anúncio" })).toHaveAttribute("href", "/publicar");
      const invite = progress.getByRole("link", { name: "Convidar pelo WhatsApp" });
      const message = new URL((await invite.getAttribute("href"))!).searchParams.get("text")!;
      expect(message).toContain(`/negocios?indicacao=${created[0]}&utm_source=whatsapp&utm_medium=indicacao&utm_campaign=convite-negocio`);
      await capture(page, testInfo, "02-pagina-de-sucesso-com-a-barra");
      await invite.evaluate(link => link.scrollIntoView({ block: "center" }));
      await page.screenshot({ path: testInfo.outputPath("journey/03-convite-pelo-whatsapp.png") });
      writeFileSync(testInfo.outputPath("journey/03-convite-pelo-whatsapp.txt"), `${await invite.getAttribute("href")}\n\n${message}\n`);
    });

    await test.step("o cartão em Meus negócios mostra o mesmo progresso", async () => {
      await page.goto("/minha-conta/perfis");
      const card = pageObject(page).getByRole("article", { name: businessName });
      await expect(card.getByRole("region", { name: `Próximos passos de ${businessName}` }).getByRole("progressbar")).toHaveAttribute("aria-valuetext", "2 de 5");
      await capture(page, testInfo, "04-meus-negocios");
    });
  }
  finally {
    await Promise.all([referrerId, ...created].map(deleteProfileFixture));
  }
});

test("a página pública mostra quem indicou o negócio e quem ele indicou", async ({ page, userCredentials, verifiedUserCredentials, categoryFixture }, testInfo) => {
  const area = { categoryId: categoryFixture.category.id, subcategoryId: categoryFixture.subcategory.id };
  const contacts = [{ number: "22999990000", isWhatsapp: true }];
  const referrer = { title: `Trilhas ${makeRandomString()}` };
  const referrerId = await createProfileFixture(verifiedUserCredentials, { ...referrer, description: "Guia de trilhas.", contacts, activityAreas: [area] });
  const referred = { title: `Bolos ${makeRandomString()}` };
  const referredId = await createProfileFixture(userCredentials, { ...referred, description: "Bolos caseiros.", contacts, activityAreas: [area], referredBy: referrerId });
  try {
    await page.goto(businessCanonicalPath({ id: referredId, ...referred }));
    const partners = pageObject(page).getByRole("region", { name: "Parceiros" });
    await expect(partners.getByRole("link", { name: referrer.title })).toHaveAttribute("href", businessCanonicalPath({ id: referrerId, ...referrer }));
    await partners.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath("journey/05-indicado-por.png") });

    await page.goto(businessCanonicalPath({ id: referrerId, ...referrer }));
    await expect(partners.getByRole("listitem").getByRole("link", { name: referred.title })).toHaveAttribute("href", businessCanonicalPath({ id: referredId, ...referred }));
    await partners.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath("journey/06-indicou.png") });
  }
  finally {
    await Promise.all([referrerId, referredId].map(deleteProfileFixture));
  }
});

test("visitante favorita um negócio depois de entrar e o encontra em Favoritos", async ({ page, userCredentials, verifiedUserCredentials, categoryFixture }, testInfo) => {
  const business = { title: `Doces ${makeRandomString()}` };
  const businessId = await createProfileFixture(verifiedUserCredentials, {
    ...business, description: "Doces caseiros.", contacts: [{ number: "22999990000", isWhatsapp: true }],
    activityAreas: [{ categoryId: categoryFixture.category.id, subcategoryId: categoryFixture.subcategory.id }],
  });
  const path = businessCanonicalPath({ id: businessId, ...business });
  const main = pageObject(page).getByRole("main");
  const toggle = (name: "Favoritar" | "Favoritado") => main.getByRole("button", { name, exact: true });
  const favorites = pageObject(page).getByRole("list", { name: "Negócios favoritos" });
  try {
    await test.step("sem conta, Favoritar pede para entrar e volta à mesma página já favoritado", async () => {
      await page.goto(path);
      await expect(toggle("Favoritar")).toHaveAttribute("aria-pressed", "false");
      expect((await toggle("Favoritar").boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await capture(page, testInfo, "07-favoritar-sem-conta");
      // A click before hydration opens no dialog.
      await click(await waitForHydration(toggle("Favoritar")));
      const dialog = pageObject(page).getByRole("dialog");
      await dialog.getByLabel("Email", { exact: true }).fill(userCredentials.email);
      await dialog.getByLabel("Senha", { exact: true }).fill(userCredentials.password);
      await click(dialog.getByRole("button", { name: "Entrar", exact: true }));
      await expect(toggle("Favoritado")).toHaveAttribute("aria-pressed", "true");
      expect(new URL(page.url()).pathname).toBe(path);
      await capture(page, testInfo, "08-favoritado");
    });

    await test.step("Favoritos em Minha conta lista o negócio", async () => {
      await click(main.getByRole("link", { name: "Ver meus favoritos", exact: true }));
      await expect(page).toHaveURL(/\/minha-conta\/favoritos$/u);
      await expect(favorites.getByRole("link", { name: business.title, exact: true })).toHaveAttribute("href", path);
      await capture(page, testInfo, "09-minha-conta-favoritos");
    });

    await test.step("desfavoritar pelo teclado tira o negócio de Favoritos", async () => {
      await page.goto(path);
      await waitForHydration(toggle("Favoritado"));
      await toggle("Favoritado").focus();
      await page.keyboard.press("Enter");
      await expect(toggle("Favoritar")).toHaveAttribute("aria-pressed", "false");
      await page.goto("/minha-conta/favoritos");
      await expect(pageObject(page).getByRole("heading", { name: "Favoritos", exact: true })).toBeVisible();
      await expect(pageObject(page).getByRole("link", { name: business.title, exact: true })).toHaveCount(0);
    });
  }
  finally {
    await deleteProfileFixture(businessId);
  }
});

test("dono com 20 pontos cria a arte para story e imprime etiquetas e cardápio com QR", async ({
  page, authentication, userCredentials, verifiedUserCredentials, categoryFixture,
}, testInfo) => {
  const area = { categoryId: categoryFixture.category.id, subcategoryId: categoryFixture.subcategory.id };
  const contacts = [{ number: "22999990000", isWhatsapp: true }];
  const journey = testInfo.outputPath("journey");
  mkdirSync(journey, { recursive: true });
  const referrerId = await createProfileFixture(verifiedUserCredentials, { title: `Trilhas ${makeRandomString()}`, description: "Guia de trilhas.", contacts, activityAreas: [area] });
  const owner = { title: `Bolos ${makeRandomString()}` };
  const ownerId = await createProfileFixture(userCredentials, { ...owner, description: "Bolos caseiros por encomenda, entregues no Centro.", contacts, activityAreas: [area], referredBy: referrerId });
  const invitedId = await createProfileFixture(verifiedUserCredentials, { title: `Pães ${makeRandomString()}`, description: "Pães.", contacts, activityAreas: [area], referredBy: ownerId });
  try {
    await createAdFixture(verifiedUserCredentials, categoryFixture, { id: invitedId } as AdvertiserProfileData, { title: "Pão de queijo", text: "Fornada diária." }, true);
    await createAdFixture(userCredentials, categoryFixture, { id: ownerId } as AdvertiserProfileData, { title: "Bolo de cenoura com chocolate", text: "Inteiro, 20 fatias." }, true);
    await authentication.login(userCredentials);

    await test.step("Meus negócios libera a arte e o material impresso com 20 pontos", async () => {
      await page.goto("/minha-conta/perfis");
      const kit = pageObject(page).getByRole("article", { name: owner.title }).getByRole("region", { name: `Divulgação de ${owner.title}` });
      await expect(kit.getByRole("link", { name: "Abrir etiquetas e cardápio" })).toHaveAttribute("href", `/minha-conta/perfis/${ownerId}/divulgacao`);
      await kit.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${journey}/10-material-liberado.png` });

      const download = page.waitForEvent("download");
      await click(kit.getByRole("button", { name: "Criar arte para story" }));
      const story = await download;
      await story.saveAs(`${journey}/11-arte-para-story.png`);
      await expect(kit.getByRole("status")).toContainText("Arte pronta");
    });

    await test.step("a página de divulgação mostra 12 etiquetas e o cardápio, cada um com QR", async () => {
      await click(pageObject(page).getByRole("article", { name: owner.title }).getByRole("link", { name: "Abrir etiquetas e cardápio" }));
      await expect(page).toHaveURL(new RegExp(`/minha-conta/perfis/${ownerId}/divulgacao$`, "u"));
      await expect(pageObject(page).getByRole("region", { name: "Etiquetas para embalagem" }).getByText("(22) 99999-0000", { exact: true })).toHaveCount(12);
      await expect(pageObject(page).getByRole("img", { name: `QR da página de ${owner.title}` })).toHaveCount(13);
      await expect(pageObject(page).getByRole("region", { name: "Cardápio" }).getByRole("listitem")).toHaveText(["Bolo de cenoura com chocolate"]);
      await page.screenshot({ path: `${journey}/12-etiquetas-e-cardapio.png`, fullPage: true });
      await page.emulateMedia({ media: "print" });
      await page.screenshot({ path: `${journey}/13-etiquetas-impressao.png`, fullPage: true });
      await page.emulateMedia({ media: "screen" });
    });
  }
  finally {
    await Promise.all([referrerId, ownerId, invitedId].map(deleteProfileFixture));
  }
});

test("dono avisa quem favoritou e aceitou ofertas por 10 pontos, e a pessoa para de receber pelo link", async ({
  page, browser, userCredentials, verifiedUserCredentials, unregisteredCredentials, categoryFixture,
}, testInfo) => {
  const area = { categoryId: categoryFixture.category.id, subcategoryId: categoryFixture.subcategory.id };
  const contacts = [{ number: "22999990000", isWhatsapp: true }];
  const referrerId = await createProfileFixture(verifiedUserCredentials, { title: `Trilhas ${makeRandomString()}`, description: "Guia de trilhas.", contacts, activityAreas: [area] });
  const owner = { title: `Bolos ${makeRandomString()}` };
  const ownerId = await createProfileFixture(userCredentials, { ...owner, description: "Bolos caseiros por encomenda.", contacts, activityAreas: [area], referredBy: referrerId });
  const invitedId = await createProfileFixture(verifiedUserCredentials, { title: `Pães ${makeRandomString()}`, description: "Pães.", contacts, activityAreas: [area], referredBy: ownerId });
  const ownerContext = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const ownerPage = await ownerContext.newPage();
  const businessPath = businessCanonicalPath({ id: ownerId, ...owner });
  try {
    await createAdFixture(verifiedUserCredentials, categoryFixture, { id: invitedId } as AdvertiserProfileData, { title: "Pão de queijo", text: "Fornada diária." }, true);
    const ad = await createAdFixture(userCredentials, categoryFixture, { id: ownerId } as AdvertiserProfileData, { title: "Bolo de pote de ninho", text: "Novo sabor, 250 ml." }, true);

    await test.step("a cliente cria a conta aceitando ofertas e favorita o negócio", async () => {
      await signUpAcceptingOffersAndFavorite(page, unregisteredCredentials, businessPath, () => page.screenshot({ path: testInfo.outputPath("journey/20-cadastro-aceita-ofertas.png"), fullPage: true }).then(() => undefined));
    });

    await test.step("Preferências mostra as ofertas ligadas", async () => {
      await page.goto("/minha-conta/preferencias");
      await expect(pageObject(page).getByRole("switch", { name: "Receber ofertas e promoções por e-mail" })).toHaveAttribute("aria-checked", "true");
      await capture(page, testInfo, "21-preferencias-ofertas-ligadas");
    });

    await test.step("o dono vê o saldo e escolhe o anúncio", async () => {
      await loginUser(ownerPage, userCredentials);
      await ownerPage.goto("/minha-conta/perfis");
      const kit = pageObject(ownerPage).getByRole("article", { name: owner.title }).getByRole("region", { name: `Divulgação de ${owner.title}` });
      await expect(kit.getByText("Saldo: 20 pontos", { exact: true })).toBeVisible();
      await kit.scrollIntoViewIfNeeded();
      await ownerPage.screenshot({ path: testInfo.outputPath("journey/22-saldo-na-divulgacao.png") });
      await ownerPage.goto("/minha-conta/anuncios");
      await click(pageObject(ownerPage).getByRole("link", { name: "Avisar quem favoritou", exact: true }));
      await expect(ownerPage).toHaveURL(new RegExp(`/minha-conta/anuncios/${ad.id}/avisar$`, "u"));
    });

    const notice = pageObject(ownerPage).getByRole("main");
    await test.step("o dono confirma o aviso para 1 pessoa e o saldo cai para 10", async () => {
      await expect(notice.getByText("20 pontos", { exact: true })).toBeVisible();
      await expect(notice.getByText("1 pessoa", { exact: true })).toBeVisible();
      await capture(ownerPage, testInfo, "23-loja-de-pontos");
      await click(await waitForHydration(notice.getByRole("button", { name: "Avisar 1 pessoa por 10 pontos", exact: true })));
      const dialog = pageObject(ownerPage).getByRole("dialog", { name: "Avisar 1 pessoa por 10 pontos?" });
      await expect(dialog).toContainText("Seu saldo fica em 10 pontos");
      await dialog.evaluate(element => Promise.all(element.getAnimations({ subtree: true }).map(animation => animation.finished)));
      await ownerPage.screenshot({ path: testInfo.outputPath("journey/24-confirmacao.png") });
      await click(dialog.getByRole("button", { name: "Avisar agora", exact: true }));
      const sent = notice.getByRole("status");
      await expect(sent).toContainText("Aviso enviado para 1 pessoa");
      await expect(sent).toContainText("Saldo: 10 pontos.");
      await capture(ownerPage, testInfo, "25-aviso-enviado");
    });

    await test.step("na mesma semana, mostra quando libera", async () => {
      await ownerPage.reload();
      await expect(notice.getByText("10 pontos", { exact: true })).toBeVisible();
      await expect(notice.getByText(/^Próximo aviso liberado em \d{2}\/\d{2}\/\d{4}, às \d{2}:\d{2}\.$/u)).toBeVisible();
      await expect(notice.getByRole("button", { name: /^Avisar \d/u })).toHaveCount(0);
      await capture(ownerPage, testInfo, "26-limite-semanal");
    });

    let unsubscribe = "";
    await test.step("a cliente recebe o e-mail fixo com o anúncio", async () => {
      const mail = await showOfferNoticeMail(page, unregisteredCredentials.email, `Novidade de ${owner.title}: Bolo de pote de ninho`);
      expect(mail.text).toContain(`/anuncio/${ad.id}/`);
      expect(mail.text).toContain("utm_source=aviso-favoritos&utm_medium=email");
      unsubscribe = mail.unsubscribe;
      await page.screenshot({ path: testInfo.outputPath("journey/27-email-aviso.png"), fullPage: true });
    });

    await test.step("o link pede confirmação e o botão desliga", async () => {
      await page.goto(unsubscribe);
      await expect(pageObject(page).getByRole("heading", { name: "Parar de receber ofertas", exact: true })).toBeVisible();
      await capture(page, testInfo, "28-parar-de-receber");
      await click(await waitForHydration(pageObject(page).getByRole("button", { name: "Não quero mais receber ofertas", exact: true })));
      await expect(pageObject(page).getByRole("heading", { name: "Pronto, você não vai mais receber ofertas", exact: true })).toBeVisible();
      await capture(page, testInfo, "29-ofertas-desligadas");
      await page.goto("/minha-conta/preferencias");
      await expect(pageObject(page).getByRole("switch", { name: "Receber ofertas e promoções por e-mail" })).toHaveAttribute("aria-checked", "false");
    });
  }
  finally {
    await ownerContext.close();
    await Promise.all([referrerId, ownerId, invitedId].map(deleteProfileFixture));
  }
});
