import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page, TestInfo } from "@playwright/test";
import { businessCanonicalPath } from "@tudomacae/advertiser-identity/businessPresentation";
import { repositoryRoot } from "../../../bin/appPorts";
import { playwrightTarget } from "../../../bin/playwrightTarget";
import { e2eRenderer } from "../../../bin/e2eStack";
import { expect, test } from "../_helpers/fixtures/readonly-category-test";
import { click } from "../_helpers/click";
import { pageObject } from "../_helpers/fixtures/POMs/pageObject";
import { installUserSession } from "../_helpers/auth/helpers/authentication";
import { createClaimableProfileFixture } from "../_helpers/advertiser-profile/profileFixtures";
import { deleteProfileFixture } from "../../_helpers/auth/db/deleteFixtureDocuments";
import { makeRandomString } from "../../_helpers/makeRandomString";
import { readDisposableSignUpLink } from "../../_helpers/auth/helpers/verificationAccounts";
import { workerFixture } from "../../_helpers/auth/helpers/workerFixture";

// Only the vinext renderer evaluates Flagship flags; it reads Wrangler's local flag store.
const flagshipApp = "bbf7fbfb-4575-410d-b948-bb1c47ef30ff";
test.skip(e2eRenderer() !== "vinext", "The business-claim flag is read only through the web Worker's Flagship binding.");
// The sign-up journey follows a native verification link, which must not become a trace or video artifact.
test.use({ trace: "off", video: "off" });

function setLocalFlag(flag: "business-claim" | "business-claim-photo" | "business-claim-contest", state: "on" | "off") {
  const base = ["exec", "wrangler", "flagship", "flags"];
  const scope = ["--local", "--persist-to", ".wrangler/state", "-c", "wrangler.web.jsonc"];
  try {
    execFileSync("pnpm", [...base, "delete", flagshipApp, flag, "--force", ...scope], { cwd: repositoryRoot, stdio: "ignore" });
  }
  catch {
    // Absent from a fresh local store.
  }
  execFileSync("pnpm", [...base, "create", flagshipApp, flag, "--default", state, ...scope], { cwd: repositoryRoot, stdio: "ignore" });
}

/** `installUserSession` expects the unverified-e-mail notice; a claimant must have a confirmed e-mail. */
async function signInVerified(page: Page, credentials: { email: string; password: string }) {
  const response = await page.request.post("/api/autenticacao/entrar", { headers: { origin: playwrightTarget().origin }, data: credentials });
  expect((await response.json()).success).toBe(true);
}

/** Shows the administrator's copy of `subject` as their mail client would render its HTML. */
async function captureAdministratorMail(page: Page, testInfo: TestInfo, email: string, subject: string, name: string) {
  let mail: { subject: string; text: string; html: string } | null = null;
  await expect.poll(async () => (mail = await workerFixture<typeof mail>("/mail", { email, subject }))?.subject).toBe(subject);
  expect(mail!.text).toContain("/admin/reivindicacoes");
  await page.setContent(`<main style="font-family:sans-serif;max-width:40rem;margin:2rem"><h1 style="font-size:1.1rem">${subject}</h1>${mail!.html}</main>`);
  await capture(page, testInfo, name);
}

async function capture(page: Page, testInfo: TestInfo, name: string) {
  const directory = testInfo.outputPath("journey");
  mkdirSync(directory, { recursive: true });
  const path = `${directory}/${name}.png`;
  // A full-page capture of a scrolled page paints the sticky header mid-image.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path, fullPage: true });
  await testInfo.attach(name, { path, contentType: "image/png" });
}

test.beforeAll(() => {
  setLocalFlag("business-claim", "on");
  setLocalFlag("business-claim-photo", "on");
  setLocalFlag("business-claim-contest", "on");
});
test.afterAll(() => {
  setLocalFlag("business-claim", "off");
  setLocalFlag("business-claim-photo", "off");
  setLocalFlag("business-claim-contest", "off");
});

test("dono pede a página, administrador aprova e o dono passa a administrar o Negócio", async ({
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

    await pageObject(page).getByLabel("Seu nome").fill("Ana Souza");
    await pageObject(page).getByLabel("Pelo CNPJ do negócio").check();
    await pageObject(page).getByLabel("CNPJ do negócio", { exact: true }).fill("11.222.333/0001-81");
    await pageObject(page).getByLabel("Mensagem para a equipe (opcional)").fill("Pode ligar de manhã.");
    await click(pageObject(page).getByRole("button", { name: "Enviar pedido" }));
    await expect(pageObject(page).getByRole("status").filter({ hasText: "Seu pedido está em análise" })).toBeVisible();
    await capture(page, testInfo, "03-pedido-em-analise");

    const adminPage = await admin.newPage();
    await captureAdministratorMail(adminPage, testInfo, adminUserCredentials.email, `Novo pedido para assumir ${title}`, "03b-admin-recebe-o-aviso");
    await installUserSession(adminPage, adminUserCredentials);
    await adminPage.goto("/admin/reivindicacoes");
    const claim = pageObject(adminPage).getByRole("region", { name: title });
    await expect(claim).toBeVisible();
    await capture(adminPage, testInfo, "04-fila-do-admin");
    await claim.getByLabel("Liguei para o telefone publicado na página e o negócio confirmou o pedido").check();
    await click(claim.getByRole("button", { name: "Aprovar" }));
    // Revalidation re-renders the queue, so the approved claim leaves it.
    await expect(pageObject(adminPage).getByText(title)).toHaveCount(0);
    await capture(adminPage, testInfo, "05-admin-aprovou");

    await page.goto(`/minha-conta/negocios/${id}/assumido`);
    await expect(pageObject(page).getByRole("heading", { name: `Agora você administra ${title}` })).toBeVisible();
    await capture(page, testInfo, "06-boas-vindas-do-novo-dono");

    await page.goto(publicPath);
    await expect(pageObject(page).getByRole("heading", { name: title, level: 1 })).toBeVisible();
    await expect(pageObject(page).getByRole("link", { name: "Assumir esta página" })).toHaveCount(0);
    await capture(page, testInfo, "07-pagina-sem-convite");
  }
  finally {
    await admin.close();
    await deleteProfileFixture(id);
  }
});

test("visitante cria a conta no pedido, confirma o e-mail pelo link e volta ao pedido para enviá-lo", async ({
  page, unregisteredCredentials, registrationPage, categoryFixture,
}, testInfo) => {
  const title = `Hotel Reivindicado ${makeRandomString()}`;
  const { id } = await createClaimableProfileFixture({
    title,
    description: "Hospedagem no centro de Macaé.",
    contacts: [{ number: "22999999997", isWhatsapp: true }],
    activityAreas: [{ categoryId: categoryFixture.category.id, subcategoryId: categoryFixture.subcategory.id }],
    sourceUrl: "https://example.com/hotel",
  });
  try {
    await page.goto(`${businessCanonicalPath({ id, title })}/reivindicar`);
    await click(pageObject(page).getByRole("button", { name: "Entrar para pedir" }));
    await registrationPage.switchToRegistration();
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
    await pageObject(page).getByLabel("Seu nome").fill("Carla Dias");
    await pageObject(page).getByLabel("Pelo CNPJ do negócio").check();
    await pageObject(page).getByLabel("CNPJ do negócio", { exact: true }).fill("11.222.333/0001-81");
    await capture(page, testInfo, "21-pedido-pronto-para-enviar");
    await click(pageObject(page).getByRole("button", { name: "Enviar pedido" }));
    await expect(pageObject(page).getByRole("status").filter({ hasText: "Seu pedido está em análise" })).toBeVisible();
    await capture(page, testInfo, "22-pedido-enviado");
  }
  finally {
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

    await claim.getByLabel("A foto mostra, legíveis: documento com o nome informado como titular, o nome do negócio ou o telefone publicado, e o bilhete com o e-mail desta conta e data recente").check();
    await click(claim.getByRole("button", { name: "Aprovar" }));
    await expect(pageObject(adminPage).getByText(title)).toHaveCount(0);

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
    await pageObject(page).getByLabel("Seu nome").fill("Carlos Prado");
    await pageObject(page).getByLabel("Pelo CNPJ do negócio").check();
    await pageObject(page).getByLabel("CNPJ do negócio", { exact: true }).fill("11.222.333/0001-81");
    await click(pageObject(page).getByRole("button", { name: "Enviar pedido" }));
    await expect(pageObject(page).getByRole("status").filter({ hasText: "Seu pedido está em análise" })).toBeVisible();
    const adminPage = await admin.newPage();
    await installUserSession(adminPage, adminUserCredentials);
    await adminPage.goto("/admin/reivindicacoes");
    const first = pageObject(adminPage).getByRole("region", { name: title });
    await first.getByLabel("O e-mail ou o telefone do CNPJ na Receita batem com os da conta").check();
    await click(first.getByRole("button", { name: "Aprovar" }));
    await expect(pageObject(adminPage).getByText(title)).toHaveCount(0);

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
    await pageObject(contenderPage).getByLabel("Seu nome").fill("Beatriz Prado");
    await pageObject(contenderPage).getByLabel("Pelo CNPJ do negócio").check();
    await pageObject(contenderPage).getByLabel("CNPJ do negócio", { exact: true }).fill("11.222.333/0001-81");
    await pageObject(contenderPage).getByLabel("Mensagem para a equipe (opcional)").fill("A oficina é minha; meu ex-sócio assumiu a página.");
    await click(pageObject(contenderPage).getByRole("button", { name: "Enviar pedido" }));
    await expect(pageObject(contenderPage).getByRole("status").filter({ hasText: "Seu pedido está em análise" })).toBeVisible();
    await capture(contenderPage, testInfo, "13-contestacao-em-analise");
    await captureAdministratorMail(adminPage, testInfo, adminUserCredentials.email, `Nova contestação de ${title}`, "13b-admin-recebe-o-aviso");

    // The current owner keeps the page while the contest is open.
    await page.goto(`${publicPath}/reivindicar`);
    await expect(pageObject(page).getByRole("status").filter({ hasText: "Esta página já é administrada pela sua conta." })).toBeVisible();

    await adminPage.goto("/admin/reivindicacoes");
    const disputed = pageObject(adminPage).getByRole("region", { name: title });
    await expect(disputed.getByText("Contestação: esta página já foi assumida por outra conta.")).toBeVisible();
    await expect(disputed.getByText(/22999999997/u)).toBeVisible();
    await expect(disputed.getByLabel("O e-mail ou o telefone do CNPJ na Receita batem com os da conta")).toHaveCount(0);
    await capture(adminPage, testInfo, "14-admin-ve-a-contestacao");
    await disputed.getByLabel("Liguei para o telefone que o negócio publicava antes de ser assumido e ele confirmou o pedido").check();
    await click(disputed.getByRole("button", { name: "Aprovar" }));
    await expect(pageObject(adminPage).getByText(title)).toHaveCount(0);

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
