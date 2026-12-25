import type { Page, TestInfo } from "@playwright/test";
import { businessCanonicalPath } from "@tudomacae/advertiser-identity/businessPresentation";
import { expect, test } from "../_helpers/fixtures";
import { pageObject } from "../_helpers/fixtures/POMs/pageObject";
import { deleteAdFixture } from "../../_helpers/auth/db/deleteFixtureDocuments";
import { workerFixture } from "../../_helpers/auth/helpers/workerFixture";
import { readDisposableSignUpLink } from "../../_helpers/auth/helpers/verificationAccounts";
import { installUserSession, signInVerified } from "../_helpers/auth/helpers/authentication";
import { showAdministratorMail } from "../_helpers/business/administratorMail";
import { expectEnlargedTextFits } from "../_helpers/expectEnlargedTextFits";
import { setLocalFlag } from "../_helpers/flagship";
import { createAdFixture } from "../_helpers/ads/createAdFixture";
import { click, waitForHydration } from "../_helpers/click";

async function capture(page: Page, testInfo: TestInfo, name: string) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await testInfo.attach(name, { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });
}

async function openReport(page: Page, path: string) {
  await page.goto(path);
  await click(await waitForHydration(pageObject(page).getByRole("link", { name: "Denunciar" })));
  await expect(pageObject(page).getByRole("heading", { name: /^Denunciar “/u, level: 1 })).toBeVisible();
}

// The confirmation follows a native verification link, which must not become a trace or video artifact.
test.use({ trace: "off", video: "off" });
// Only the vinext renderer evaluates Flagship flags; see `setLocalFlag`.
test.skip(process.env.E2E_RENDERER !== "vinext", "A denúncia depende da flag content-reports.");
test.beforeAll(() => {
  setLocalFlag("content-reports", "on");
  setLocalFlag("content-moderation", "on");
});
test.afterAll(() => {
  setLocalFlag("content-reports", "off");
  setLocalFlag("content-moderation", "off");
});

test("um visitante denuncia sem se identificar, uma pessoa identificada tira o Negócio do ar e o administrador decide", async ({
  browser, page, userCredentials, adminUserCredentials, adProfileFixture, adFixture,
}, testInfo) => {
  const businessPath = businessCanonicalPath({ id: adProfileFixture.id, title: adProfileFixture.title });
  const admin = await browser.newContext();
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await openReport(page, `/anuncio/${adFixture.id}/${adFixture.slug}`);
    await (await waitForHydration(pageObject(page).getByRole("radio", { name: "Suspeita de golpe" }))).check();
    await pageObject(page).getByRole("radio", { name: /Sem me identificar/u }).check();
    await pageObject(page).getByLabel("O que está errado?").fill("Pediu depósito antes de mostrar o produto.");
    await capture(page, testInfo, "01-visitante-denuncia");
    await click(pageObject(page).getByRole("button", { name: "Enviar denúncia" }));
    await expect(pageObject(page).getByRole("heading", { name: "Denúncia enviada" })).toBeVisible();
    await capture(page, testInfo, "02-visitante-enviou");
    await expectEnlargedTextFits(page, [320, 390]);
    await page.goBack();
    await expect(await waitForHydration(pageObject(page).getByRole("radio", { name: /Sem me identificar/u }))).toBeVisible();
    await expect(pageObject(page).getByRole("button", { name: "Enviando…" })).toHaveCount(0);
    await showAdministratorMail(page, adminUserCredentials.email, "Denúncia urgente no Tudo Macaé: Suspeita de golpe", () => capture(page, testInfo, "03-email-do-administrador"), "/admin/denuncias");

    await signInVerified(page, userCredentials);
    await openReport(page, businessPath);
    await (await waitForHydration(pageObject(page).getByRole("radio", { name: "Imagem íntima publicada sem autorização" }))).check();
    await pageObject(page).getByRole("radio", { name: /Com meu nome e e-mail/u }).check();
    await pageObject(page).getByLabel("Seu nome").fill("Ana Souza");
    await pageObject(page).getByLabel("O que está errado?").fill("A foto do perfil é minha e eu não autorizei.");
    await capture(page, testInfo, "04-notificacao-identificada");
    await pageObject(page).getByRole("radio", { name: "Esse negócio é meu" }).check();
    await expect(pageObject(page).getByRole("radio", { name: /Sem me identificar/u })).toHaveCount(0);
    await pageObject(page).getByLabel("Qual é a sua ligação com o negócio?").fill("Sou a dona da loja.");
    await capture(page, testInfo, "04b-esse-negocio-e-meu");
    await expectEnlargedTextFits(page, [320, 390]);
    await click(pageObject(page).getByRole("button", { name: "Enviar denúncia" }));
    await expect(pageObject(page).getByText("Enviamos uma confirmação para o seu e-mail.")).toBeVisible();
    await openReport(page, businessPath);
    await (await waitForHydration(pageObject(page).getByRole("radio", { name: "Imagem íntima publicada sem autorização" }))).check();
    await pageObject(page).getByRole("radio", { name: /Com meu nome e e-mail/u }).check();
    await pageObject(page).getByLabel("Seu nome").fill("Ana Souza");
    await pageObject(page).getByLabel("O que está errado?").fill("A foto do perfil é minha e eu não autorizei.");
    await expectEnlargedTextFits(page, [320, 390]);
    await click(pageObject(page).getByRole("button", { name: "Enviar denúncia" }));
    await expect(pageObject(page).getByText("Enviamos uma confirmação para o seu e-mail.")).toBeVisible();
    expect((await page.goto(businessPath))!.status()).toBe(404);

    const adminPage = await admin.newPage();
    await installUserSession(adminPage, adminUserCredentials);
    await adminPage.goto("/admin/denuncias");
    const queue = pageObject(adminPage).getByRole("main").getByRole("listitem");
    const business = queue.filter({ hasText: adProfileFixture.title });
    await expect(business).toContainText("Prazo legal para decidir");
    await expect(business).toContainText("Ana Souza");
    await expect(business).toContainText("Esse negócio é meu");
    await capture(adminPage, testInfo, "05-fila");
    await expectEnlargedTextFits(adminPage, [320, 390], width => capture(adminPage, testInfo, `05-fila-ampliada-${width}`));
    await adminPage.setViewportSize({ width: 390, height: 844 });
    await capture(adminPage, testInfo, "06-fila-celular");
    await (await waitForHydration(business.getByLabel("Motivo", { exact: true }))).fill("A foto expõe uma pessoa sem autorização.");
    await click(business.getByRole("button", { name: /^Encerrar e manter oculto/u }));
    await expect(business).toHaveCount(0);
    await expect(pageObject(adminPage).getByText(`Denúncias sobre “${adProfileFixture.title}” encerradas. O conteúdo continua oculto.`)).toBeFocused();
    await capture(adminPage, testInfo, "06b-decisao-confirmada");

    const ad = queue.filter({ hasText: adFixture.title });
    await (await waitForHydration(ad.getByLabel("Motivo", { exact: true }))).fill("O anúncio saiu do site com o negócio.");
    await click(ad.getByRole("button", { name: /^Encerrar e manter oculto/u }));
    await expect(ad).toHaveCount(0);

    await showAdministratorMail(page, userCredentials.email, "Decidimos sobre sua denúncia no Tudo Macaé", () => capture(page, testInfo, "07-email-da-decisao"), "Motivo: A foto expõe uma pessoa sem autorização.");
    await showAdministratorMail(page, userCredentials.email, `Ocultamos o negócio “${adProfileFixture.title}” no Tudo Macaé`, () => capture(page, testInfo, "08-email-do-dono"), "Motivo: Ocultamos por precaução");
    await showAdministratorMail(page, userCredentials.email, `Mantivemos o negócio “${adProfileFixture.title}” oculto no Tudo Macaé`, () => capture(page, testInfo, "08b-decisao-ao-dono"), "Motivo: A foto expõe uma pessoa sem autorização.");
    await adminPage.goto("/admin/historico");
    await expect(pageObject(adminPage).getByRole("listitem").filter({ hasText: adProfileFixture.title })).toContainText([/^Decidiu denúncias sobre/u, /^Ocultou .*Sistema, após denúncia identificada de imagem íntima/u]);
    await capture(adminPage, testInfo, "09-historico");
  }
  finally {
    await admin.close();
  }
});

test("uma pessoa confirma o e-mail, volta à denúncia que estava preenchendo e o administrador mantém o anúncio", async ({
  browser, page, userCredentials, adminUserCredentials, adProfileFixture, categoryFixture,
}, testInfo) => {
  const title = "Bicicleta".repeat(12);
  const ad = await createAdFixture(userCredentials, categoryFixture, adProfileFixture, { title, text: "Bicicleta usada em bom estado." }, true);
  const admin = await browser.newContext();
  try {
    // The ad fixture confirms the address of its owner.
    await workerFixture("/verify", { email: userCredentials.email, emailVerified: false });
    await installUserSession(page, userCredentials);
    await openReport(page, `/anuncio/${ad.id}/${ad.slug}`);
    await (await waitForHydration(pageObject(page).getByRole("radio", { name: "Propaganda repetida" }))).check();
    await pageObject(page).getByRole("radio", { name: /Com meu nome e e-mail/u }).check();
    await expectEnlargedTextFits(page, [320, 390]);
    await click(pageObject(page).getByRole("link", { name: "Confirmar e-mail" }));
    await waitForHydration(pageObject(page).getByRole("button", { name: "Enviar e-mail" }).filter({ visible: true }));
    await expectEnlargedTextFits(page, [320, 390]);
    await click(pageObject(page).getByRole("button", { name: "Enviar e-mail" }).filter({ visible: true }));
    await expect(pageObject(page).getByRole("status").filter({ visible: true }).filter({ hasText: /E-mail enviado|Link disponível no console/ })).toBeVisible();
    const link = await readDisposableSignUpLink(userCredentials.email);
    // Evaluate keeps the credential out of Playwright navigation step titles.
    await page.evaluate(url => window.location.assign(url), link);
    await expect(pageObject(page).getByText("Agora você já pode enviar a denúncia com identificação.")).toBeVisible();
    await expectEnlargedTextFits(page, [320, 390], width => capture(page, testInfo, `10-email-confirmado-ampliado-${width}`));
    await click(pageObject(page).getByRole("link", { name: "Continuar a denúncia" }).filter({ visible: true }));
    await expect(pageObject(page).getByText("Seu e-mail está confirmado. Você já pode enviar a denúncia com identificação.")).toBeVisible();
    await expectEnlargedTextFits(page, [320, 390], width => capture(page, testInfo, `11-conta-confirmada-ampliada-${width}`));
    await click(pageObject(page).getByRole("link", { name: "Continuar a denúncia" }).filter({ visible: true }));
    await (await waitForHydration(pageObject(page).getByLabel("Seu nome"))).fill("Ana Souza");
    await expect(pageObject(page).getByRole("radio", { name: "Propaganda repetida" })).toBeChecked();
    await pageObject(page).getByLabel("O que está errado?").fill("Anúncio repetido.");
    await click(pageObject(page).getByRole("button", { name: "Enviar denúncia" }));
    await expect(pageObject(page).getByText("Enviamos uma confirmação para o seu e-mail.")).toBeVisible();

    const adminPage = await admin.newPage();
    await installUserSession(adminPage, adminUserCredentials);
    await adminPage.goto("/admin/denuncias");
    const report = pageObject(adminPage).getByRole("main").getByRole("listitem").filter({ hasText: title });
    await (await waitForHydration(report.getByLabel("Motivo", { exact: true }))).fill("O anúncio aparece uma vez só.");
    await click(report.getByRole("button", { name: /^Encerrar e manter no site/u }));
    await expect(report).toHaveCount(0);
    await expect(pageObject(adminPage).getByText(`Denúncias sobre “${title}” encerradas.`)).toBeFocused();
    await expectEnlargedTextFits(adminPage, [320, 390], width => capture(adminPage, testInfo, `12-decisao-titulo-longo-${width}`));
  }
  finally {
    await admin.close();
    await deleteAdFixture(ad.id);
  }
});
