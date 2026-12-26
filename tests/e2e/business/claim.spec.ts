import { join } from "node:path";
import { businessCanonicalPath } from "@tudomacae/advertiser-identity/businessPresentation";
import { repositoryRoot } from "../../../bin/appPorts";
import { e2eRenderer } from "../../../bin/e2eStack";
import { expect, test } from "../_helpers/fixtures/readonly-category-test";
import { click, waitForHydration } from "../_helpers/click";
import { setLocalFlag } from "../_helpers/flagship";
import { pageObject } from "../_helpers/fixtures/POMs/pageObject";
import { installUserSession, signInVerified } from "../_helpers/auth/helpers/authentication";
import { createClaimableProfileFixture } from "../_helpers/advertiser-profile/profileFixtures";
import { deleteProfileFixture } from "../../_helpers/auth/db/deleteFixtureDocuments";
import { makeRandomString } from "../../_helpers/makeRandomString";
import { readDisposableSignUpLink } from "../../_helpers/auth/helpers/verificationAccounts";
import { takeOverByWhatsapp } from "../_helpers/business/takeOverByWhatsapp";
import { captureJourney as capture } from "../_helpers/business/captureJourney";
import { showAdministratorMail } from "../_helpers/business/administratorMail";
import { draftDescription, draftPhoto, expectNoInvitationInSiteSearch, fillRequest, findOwnPage, openImprovedPage, openRequestElsewhere, publishDraft, searchSiteFor } from "./claimPreviewSteps";

test.skip(e2eRenderer() !== "vinext", "The claim photo and contest flags are read only through the web Worker's Flagship binding.");
// The sign-up journey follows a native verification link, which must not become a trace or video artifact.
test.use({ trace: "off", video: "off" });

const reviewFlags = ["business-claim-photo", "business-claim-contest"];
test.beforeAll(() => reviewFlags.forEach(flag => setLocalFlag(flag, "on")));
test.afterAll(() => reviewFlags.forEach(flag => setLocalFlag(flag, "off")));

test("dono pede a página, administrador aprova e o dono passa a administrar o Negócio (TDM-006 v1)", async ({
  browser, page, verifiedUserCredentials, adminUserCredentials, categoryFixture,
}, testInfo) => {
  const title = `Padaria Reivindicada ${makeRandomString()}`;
  const { id } = await createClaimableProfileFixture({
    title,
    description: "Pães e cafés no centro de Macaé.",
    contacts: [{ number: "22999999999", isWhatsapp: true }],
    activityAreas: [{ categoryId: categoryFixture.category.id, subcategoryId: categoryFixture.subcategory.id }],
    sourceUrl: "https://example.com/padaria",
  });
  const publicPath = businessCanonicalPath({ id, title });
  const admin = await browser.newContext();
  try {
    setLocalFlag("business-claim-preview", "on");
    await findOwnPage(page, title);
    await draftDescription(page, "Pães de fermentação natural.");
    await draftPhoto(page, title);
    setLocalFlag("business-claim-preview", "off");
    await page.goto(publicPath);
    const invite = pageObject(page).getByRole("link", { name: "Assumir esta página" });
    await expect(invite).toBeVisible();
    await capture(page, testInfo, "01-visitante-ve-o-convite");

    await signInVerified(page, verifiedUserCredentials);
    await page.goto(publicPath);
    await expect(pageObject(page).getByRole("button", { name: "Minha conta", exact: true })).toBeVisible();
    await click(pageObject(page).getByRole("link", { name: "Assumir esta página" }));
    await expect(pageObject(page).getByLabel("Seu nome")).toBeVisible();
    await capture(page, testInfo, "02-dono-abre-o-pedido");
    await fillRequest(page, "Ana Souza");
    await pageObject(page).getByLabel("Mensagem para a equipe (opcional)").fill("Pode ligar de manhã.");
    await click(pageObject(page).getByRole("button", { name: "Enviar pedido" }));
    await expect(pageObject(page).getByRole("status").filter({ hasText: "Seu pedido está em análise" })).toBeVisible();
    await expect(pageObject(page).getByText("continua guardado neste aparelho")).toBeVisible();
    await capture(page, testInfo, "03-pedido-em-analise");

    const adminPage = await admin.newPage();
    await showAdministratorMail(adminPage, adminUserCredentials.email, `Novo pedido para assumir ${title}`, () => capture(adminPage, testInfo, "03b-admin-recebe-o-aviso"));
    await installUserSession(adminPage, adminUserCredentials);
    await adminPage.goto("/admin/reivindicacoes");
    const claim = pageObject(adminPage).getByRole("region", { name: title });
    await expect(claim).toBeVisible();
    await capture(adminPage, testInfo, "04-fila-do-admin");
    await (await waitForHydration(claim.getByRole("radio", { name: "Aprovar e transferir a página" }))).check();
    await claim.getByLabel("Liguei para o telefone publicado na página e o negócio confirmou o pedido").check();
    await click(claim.getByRole("button", { name: "Aprovar" }));
    // Revalidation re-renders the queue, so the approved claim leaves it and only the confirmation names the Business.
    await expect(claim).toHaveCount(0);
    await expect(pageObject(adminPage).getByText(`O pedido de Ana Souza para assumir ${title} foi aprovado. A página agora é dessa conta.`)).toBeFocused();
    await capture(adminPage, testInfo, "05-admin-aprovou");

    await page.goto(`/minha-conta/negocios/${id}/assumido`);
    await expect(pageObject(page).getByRole("heading", { name: `Agora você administra ${title}` })).toBeVisible();
    await capture(page, testInfo, "06-boas-vindas-do-novo-dono");
    await publishDraft(page, publicPath, name => capture(page, testInfo, name));

    await page.goto(publicPath);
    await expect(pageObject(page).getByRole("heading", { name: title, level: 1 })).toBeVisible();
    await expect(pageObject(page).getByRole("link", { name: "Assumir esta página" })).toHaveCount(0);
    await expect(pageObject(page).getByText("Pães de fermentação natural.")).toBeVisible();
    await expect(pageObject(page).getByRole("img", { name: title, exact: true })).toBeVisible();
    await capture(page, testInfo, "07-pagina-sem-convite");
    await expectNoInvitationInSiteSearch(page, { id, title });
  }
  finally {
    await admin.close();
    await deleteProfileFixture(id);
  }
});

test("visitante acha a página, experimenta como ela pode ficar, cria a conta no pedido, confirma o e-mail pelo link e volta ao pedido para enviá-lo (TDM-005 v1)", async ({
  browser, page, unregisteredCredentials, registrationPage, categoryFixture,
}, testInfo) => {
  const title = `Hotel Reivindicado ${makeRandomString()}`;
  const { id } = await createClaimableProfileFixture({
    title,
    description: "Hospedagem no centro de Macaé.",
    contacts: [{ number: "22999999997", isWhatsapp: true }],
    activityAreas: [{ categoryId: categoryFixture.category.id, subcategoryId: categoryFixture.subcategory.id }],
    sourceUrl: "https://example.com/hotel",
  });
  setLocalFlag("business-claim-preview", "on");
  try {
    await (await searchSiteFor(page, { id, title })).press("Enter");
    await draftDescription(page, "Quartos com vista para o mar.");
    await click(pageObject(page).getByRole("link", { name: "É minha, quero assumir", exact: true }));
    const signUp = pageObject(page).getByRole("button", { name: "Criar conta ou entrar" });
    // A click before hydration opens no dialog; the first spec on a fresh vinext server hits it.
    await waitForHydration(signUp);
    await click(signUp);
    await expect(pageObject(page).getByText("Crie uma conta para pedir esta página. Depois, confirme o e-mail pelo link que vamos enviar.")).toBeVisible();
    await capture(page, testInfo, "18-visitante-cria-conta-no-pedido");
    await registrationPage.register(unregisteredCredentials.email, unregisteredCredentials.password);
    await expect(pageObject(page).getByText(/volte a esta página para enviar o pedido/u)).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await capture(page, testInfo, "19-pedido-espera-a-confirmacao");

    const link = await readDisposableSignUpLink(unregisteredCredentials.email);
    // Evaluate keeps the credential out of Playwright navigation step titles.
    await page.evaluate(url => window.location.assign(url), link);
    await expect(pageObject(page).getByRole("heading", { name: "E-mail confirmado", exact: true }).filter({ visible: true })).toBeVisible();
    await expect(pageObject(page).getByText("Agora você já pode enviar o pedido da página.")).toBeVisible();
    await capture(page, testInfo, "20-email-confirmado-volta-ao-pedido");
    await click(pageObject(page).getByRole("link", { name: "Continuar o pedido" }).filter({ visible: true }));
    await click(pageObject(page).getByRole("link", { name: "Continuar o pedido" }).filter({ visible: true }));

    await expect(pageObject(page).getByRole("heading", { name: `Assumir a página de ${title}`, level: 1 })).toBeVisible();
    const sendElsewhere = await openRequestElsewhere(browser, page, businessCanonicalPath({ id, title }));
    await fillRequest(page, "Carla Dias");
    await capture(page, testInfo, "21-pedido-pronto-para-enviar");
    await click(pageObject(page).getByRole("button", { name: "Enviar pedido" }));
    await expect(pageObject(page).getByRole("status").filter({ hasText: "Seu pedido está em análise" })).toBeVisible();
    await capture(page, testInfo, "22-pedido-enviado");
    await expect(pageObject(page).getByText("continua guardado neste aparelho")).toBeVisible();
    await sendElsewhere();

    await page.goto(businessCanonicalPath({ id, title }));
    await click(pageObject(page).getByRole("link", { name: "Assumir esta página", exact: true }));
    await expect(await openImprovedPage(page)).toHaveValue("Hospedagem no centro de Macaé.");
  }
  finally {
    setLocalFlag("business-claim-preview", "off");
    await deleteProfileFixture(id);
  }
});

test("dono sem CNPJ envia fotos e o administrador aprova conferindo as fotos", async ({
  browser, page, verifiedUserCredentials, adminUserCredentials, categoryFixture,
}, testInfo) => {
  const title = `Costureira Reivindicada ${makeRandomString()}`;
  const { id } = await createClaimableProfileFixture({
    title,
    description: "Ajustes e consertos de roupa.",
    contacts: [{ number: "22999999998", isWhatsapp: true }],
    activityAreas: [{ categoryId: categoryFixture.category.id, subcategoryId: categoryFixture.subcategory.id }],
    sourceUrl: "https://example.com/costureira",
  });
  const admin = await browser.newContext();
  try {
    await signInVerified(page, verifiedUserCredentials);
    await page.goto(businessCanonicalPath({ id, title }));
    await click(pageObject(page).getByRole("link", { name: "Assumir esta página" }));
    await waitForHydration(pageObject(page).getByLabel("Seu nome"));
    await pageObject(page).getByLabel("Seu nome").fill("Maria Lima");
    await pageObject(page).getByLabel("Não tenho CNPJ: vou enviar a foto de um documento").check();
    await pageObject(page).getByLabel("Foto do documento com o bilhete").setInputFiles(join(repositoryRoot, "tests/e2e/fixtures/profile-photo-gradient-256.png"));
    await capture(page, testInfo, "08-dono-escolhe-fotos");
    await click(pageObject(page).getByRole("button", { name: "Enviar pedido" }));
    await expect(pageObject(page).getByRole("status").filter({ hasText: "Seu pedido está em análise" })).toBeVisible();

    const adminPage = await admin.newPage();
    await installUserSession(adminPage, adminUserCredentials);
    await adminPage.goto("/admin/reivindicacoes");
    const claim = pageObject(adminPage).getByRole("region", { name: title });
    const photo = claim.getByRole("img", { name: "Foto 1 enviada por Maria Lima" });
    await expect(photo).toBeVisible();
    // The bytes come from the private bucket through the admin-only route; a broken image has no natural width.
    await expect.poll(() => photo.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await capture(adminPage, testInfo, "09-admin-ve-as-fotos");

    const visitorPhoto = await page.request.get(await photo.getAttribute("src") ?? "");
    expect(visitorPhoto.status()).toBe(403);

    await (await waitForHydration(claim.getByRole("radio", { name: "Aprovar e transferir a página" }))).check();

    await claim.getByLabel("A foto mostra, legíveis: documento com o nome informado como titular, o nome do negócio ou o telefone publicado, e o bilhete com o e-mail desta conta e data recente").check();
    await click(claim.getByRole("button", { name: "Aprovar" }));
    await expect(claim).toHaveCount(0);

    await page.goto(`/minha-conta/negocios/${id}/assumido`);
    await expect(pageObject(page).getByRole("heading", { name: `Agora você administra ${title}` })).toBeVisible();
    await capture(page, testInfo, "10-boas-vindas-apos-fotos");
  }
  finally {
    await admin.close();
    await deleteProfileFixture(id);
  }
});

test("outra pessoa contesta um Negócio já assumido e o administrador transfere depois de ligar para o telefone anterior", async ({
  browser, page, verifiedUserCredentials, anotherVerifiedUserCredentials, adminUserCredentials, categoryFixture,
}, testInfo) => {
  const title = `Oficina Contestada ${makeRandomString()}`;
  const { id } = await createClaimableProfileFixture({
    title,
    description: "Mecânica de motos.",
    contacts: [{ number: "22999999997", isWhatsapp: true }],
    activityAreas: [{ categoryId: categoryFixture.category.id, subcategoryId: categoryFixture.subcategory.id }],
    sourceUrl: "https://example.com/oficina",
  });
  const publicPath = businessCanonicalPath({ id, title });
  const admin = await browser.newContext();
  const contender = await browser.newContext();
  try {
    // Someone takes the page first, through an approved claim.
    await signInVerified(page, verifiedUserCredentials);
    await page.goto(`${publicPath}/reivindicar`);
    await waitForHydration(pageObject(page).getByLabel("Seu nome"));
    await pageObject(page).getByLabel("Seu nome").fill("Carlos Prado");
    await pageObject(page).getByLabel("Pelo CNPJ do negócio").check();
    await pageObject(page).getByLabel("CNPJ do negócio", { exact: true }).fill("11.222.333/0001-81");
    await click(pageObject(page).getByRole("button", { name: "Enviar pedido" }));
    await expect(pageObject(page).getByRole("status").filter({ hasText: "Seu pedido está em análise" })).toBeVisible();
    const adminPage = await admin.newPage();
    await installUserSession(adminPage, adminUserCredentials);
    await adminPage.goto("/admin/reivindicacoes");
    const first = pageObject(adminPage).getByRole("region", { name: title });
    await (await waitForHydration(first.getByRole("radio", { name: "Aprovar e transferir a página" }))).check();
    await first.getByLabel("O e-mail ou o telefone do CNPJ na Receita batem com os da conta").check();
    await click(first.getByRole("button", { name: "Aprovar" }));
    await expect(first).toHaveCount(0);

    const contenderPage = await contender.newPage();
    await contenderPage.goto(publicPath);
    const contest = pageObject(contenderPage).getByRole("link", { name: "Contestar" });
    await expect(contest).toBeVisible();
    await expect(pageObject(contenderPage).getByRole("link", { name: "Assumir esta página" })).toHaveCount(0);
    await capture(contenderPage, testInfo, "11-pagina-assumida-com-contestar");

    await signInVerified(contenderPage, anotherVerifiedUserCredentials);
    await contenderPage.goto(publicPath);
    await click(pageObject(contenderPage).getByRole("link", { name: "Contestar" }));
    await expect(pageObject(contenderPage).getByRole("heading", { name: `Contestar a página de ${title}`, level: 1 })).toBeVisible();
    await capture(contenderPage, testInfo, "12-contestante-abre-o-pedido");
    await waitForHydration(pageObject(contenderPage).getByLabel("Seu nome"));
    await pageObject(contenderPage).getByLabel("Seu nome").fill("Beatriz Prado");
    await pageObject(contenderPage).getByLabel("Pelo CNPJ do negócio").check();
    await pageObject(contenderPage).getByLabel("CNPJ do negócio", { exact: true }).fill("11.222.333/0001-81");
    await pageObject(contenderPage).getByLabel("Mensagem para a equipe (opcional)").fill("A oficina é minha; meu ex-sócio assumiu a página.");
    await click(pageObject(contenderPage).getByRole("button", { name: "Enviar pedido" }));
    await expect(pageObject(contenderPage).getByRole("status").filter({ hasText: "Seu pedido está em análise" })).toBeVisible();
    await capture(contenderPage, testInfo, "13-contestacao-em-analise");
    await showAdministratorMail(adminPage, adminUserCredentials.email, `Nova contestação de ${title}`, () => capture(adminPage, testInfo, "13b-admin-recebe-o-aviso"));

    // The current owner keeps the page while the contest is open.
    await page.goto(`${publicPath}/reivindicar`);
    await expect(pageObject(page).getByRole("status").filter({ hasText: "Esta página já é administrada pela sua conta." })).toBeVisible();

    await adminPage.goto("/admin/reivindicacoes");
    const disputed = pageObject(adminPage).getByRole("region", { name: title });
    await expect(disputed.getByText("Contestação: esta página já foi assumida por outra conta.")).toBeVisible();
    await expect(disputed.getByText("(22) 99999-9997")).toBeVisible();
    await (await waitForHydration(disputed.getByRole("radio", { name: "Aprovar e transferir a página" }))).check();
    await expect(disputed.getByLabel("O e-mail ou o telefone do CNPJ na Receita batem com os da conta")).toHaveCount(0);
    await capture(adminPage, testInfo, "14-admin-ve-a-contestacao");
    await disputed.getByLabel("Liguei para o telefone que o negócio publicava antes de ser assumido e ele confirmou o pedido").check();
    await click(disputed.getByRole("button", { name: "Aprovar" }));
    await expect(disputed).toHaveCount(0);

    await contenderPage.goto(`/minha-conta/negocios/${id}/assumido`);
    await expect(pageObject(contenderPage).getByRole("heading", { name: `Agora você administra ${title}` })).toBeVisible();
    await capture(contenderPage, testInfo, "15-contestante-passa-a-administrar");

    await page.goto(`${publicPath}/reivindicar`);
    await expect(pageObject(page).getByRole("heading", { name: `Contestar a página de ${title}`, level: 1 })).toBeVisible();
  }
  finally {
    await admin.close();
    await contender.close();
    await deleteProfileFixture(id);
  }
});

// The flag replaces the first screen of the request, so it is on only for this journey and never in a parallel file.
test.describe("com a confirmação pelo WhatsApp", () => {
  test.beforeAll(() => setLocalFlag("business-claim-whatsapp", "on"));
  test.afterAll(() => setLocalFlag("business-claim-whatsapp", "off"));

  test("dono confirma pelo WhatsApp publicado, vê a página assumida e chega à edição", async ({ page, verifiedUserCredentials, categoryFixture }) => {
    await signInVerified(page, verifiedUserCredentials);
    await takeOverByWhatsapp(page, { categoryId: categoryFixture.category.id, subcategoryId: categoryFixture.subcategory.id }, verifiedUserCredentials);
  });
});
