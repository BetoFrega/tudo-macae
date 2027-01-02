import type { Page, TestInfo } from "@playwright/test";
import { businessCanonicalPath } from "@tudomacae/advertiser-identity/businessPresentation";
import { moderationRules } from "@tudomacae/advertiser-identity/moderation";
import { expect, test } from "../_helpers/fixtures";
import { pageObject } from "../_helpers/fixtures/POMs/pageObject";
import { installUserSession, signInVerified } from "../_helpers/auth/helpers/authentication";
import { expectEnlargedTextFits } from "../_helpers/expectEnlargedTextFits";
import { expectTextWhole } from "../_helpers/expectTextWhole";
import { expectSelectListFits } from "../_helpers/expectSelectListFits";
import { makeRandomString } from "../../_helpers/makeRandomString";
import { showAdministratorMail } from "../_helpers/business/administratorMail";
import { click, waitForHydration } from "../_helpers/click";
import { deleteAdFixture } from "../../_helpers/auth/db/deleteFixtureDocuments";
import { workerFixture } from "../../_helpers/auth/helpers/workerFixture";
import { readDisposableSignUpLink } from "../../_helpers/auth/helpers/verificationAccounts";
import { createAdFixture } from "../_helpers/ads/createAdFixture";

async function capture(page: Page, testInfo: TestInfo, name: string) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await testInfo.attach(name, { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });
}

/** Goes from the first rule to the longest by keyboard; the field then shows it whole and has the focus. */
async function expectLongestRuleFits(page: Page) {
  const rules = Object.values(moderationRules);
  const longest = rules.reduce((longer, rule) => rule.length > longer.length ? rule : longer);
  const field = pageObject(page).getByRole("combobox", { name: "Regra" });
  const option = (name: string) => pageObject(page).getByRole("option", { name, exact: true });
  await field.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Home");
  await expect(option(rules[0]!)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(field).toHaveText(rules[0]!);
  await expect(field).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(option(rules[0]!)).toBeFocused();
  for (const rule of rules.slice(1, rules.indexOf(longest) + 1)) {
    await page.keyboard.press("ArrowDown");
    await expect(option(rule)).toBeFocused();
  }
  await page.keyboard.press("Enter");
  await expect(field).toBeFocused();
  await expect(field).toHaveText(longest);
  await expectTextWhole(field);
}

async function decide(page: Page, reason: string, decision: string, confirmation: string) {
  const panel = pageObject(page).getByRole("region", { name: "Visibilidade no site" });
  const field = await waitForHydration(panel.getByLabel("Motivo", { exact: true }));
  await field.fill(reason);
  await click(panel.getByRole("button", { name: decision, exact: true }));
  await expect(panel.getByRole("status").filter({ hasText: confirmation })).toBeVisible();
}

async function openReport(page: Page, path: string) {
  await page.goto(path);
  await click(await waitForHydration(pageObject(page).getByRole("link", { name: "Denunciar" })));
  await expect(pageObject(page).getByRole("heading", { name: /^Denunciar “/u, level: 1 })).toBeVisible();
}

// The confirmation follows a native verification link, which must not become a trace or video artifact.
test.use({ trace: "off", video: "off" });
// One word wider than a phone at 200% text.
test.use({ adProfileName: "SupermercadoEPanificadoraDoLitoralNorte" });
// Only the vinext renderer evaluates Flagship flags; `e2e-stack.mjs` keeps on the two that these journeys need.
test.skip(process.env.E2E_RENDERER !== "vinext", "A moderação e a denúncia dependem de flags.");

test("uma pessoa confirma o e-mail, volta à denúncia que estava preenchendo e o administrador mantém o anúncio", async ({
  browser, page, userCredentials, adminUserCredentials, adProfileFixture, categoryFixture,
}, testInfo) => {
  const title = `${"Bicicleta".repeat(11)}${makeRandomString()}`;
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

test("administrador oculta um Negócio, o dono pede revisão e o administrador restaura", async ({
  browser, page, userCredentials, adminUserCredentials, adProfileFixture, adFixture,
}, testInfo) => {
  const businessPath = businessCanonicalPath({ id: adProfileFixture.id, title: adProfileFixture.title });
  const adPath = `/anuncio/${adFixture.id}/${adFixture.slug}`;
  const admin = await browser.newContext();
  try {
    await page.goto(businessPath);
    await expect(pageObject(page).getByRole("heading", { name: adProfileFixture.title, level: 1 })).toBeVisible();

    const adminPage = await admin.newPage();
    await installUserSession(adminPage, adminUserCredentials);
    await adminPage.goto(`/admin/anuncios/${adFixture.id}`);
    await expect(pageObject(adminPage).getByRole("button", { name: "Ocultar anúncio" })).toBeVisible();
    const profileLink = pageObject(adminPage).getByRole("link", { name: adProfileFixture.title, exact: true });
    await expectEnlargedTextFits(adminPage, [320, 390], () => expectTextWhole(profileLink));

    await adminPage.goto(`/admin/perfis/${adProfileFixture.id}`);
    const rule = await waitForHydration(pageObject(adminPage).getByRole("combobox", { name: "Regra" }));
    await expectEnlargedTextFits(adminPage, [320, 390], async (width) => {
      await expectSelectListFits(adminPage, "Regra", width);
      await expectLongestRuleFits(adminPage);
    });
    await click(rule);
    await click(pageObject(adminPage).getByRole("option", { name: "Informações falsas ou enganosas" }));
    await decide(adminPage, "O telefone publicado é de outra empresa.", "Ocultar negócio", "O negócio foi ocultado.");
    await expect(pageObject(adminPage).getByRole("button", { name: "Restaurar negócio" })).toBeVisible();
    await capture(adminPage, testInfo, "01-admin-ocultou");

    for (const path of [businessPath, adPath]) expect((await page.goto(path))!.status(), path).toBe(404);

    await showAdministratorMail(page, userCredentials.email, `Ocultamos o negócio “${adProfileFixture.title}” no Tudo Macaé`, () => capture(page, testInfo, "02-email-do-dono"), "Motivo: O telefone publicado é de outra empresa.");
    await signInVerified(page, userCredentials);
    await page.goto("/minha-conta/perfis");
    await expect(pageObject(page).getByText("Motivo: O telefone publicado é de outra empresa.")).toBeVisible();
    await click(await waitForHydration(pageObject(page).getByRole("button", { name: `Pedir revisão: ${adProfileFixture.title}` })));
    await pageObject(page).getByLabel("Por que deve voltar para o site?").fill("Troquei o número, já corrigi no perfil.");
    await click(pageObject(page).getByRole("button", { name: "Enviar pedido" }));
    const reviewRequested = pageObject(page).getByText(/Você pediu revisão em/u);
    await expect(reviewRequested).toBeVisible();
    await expectEnlargedTextFits(page, [320, 390], () => expectTextWhole(reviewRequested));
    await capture(page, testInfo, "03-dono-pediu-revisao");

    await adminPage.goto(`/admin/perfis/${adProfileFixture.id}`);
    await expect(pageObject(adminPage).getByText(/Troquei o número/u)).toBeVisible();
    await decide(adminPage, "Telefone corrigido.", "Restaurar negócio", "O negócio foi restaurado.");

    expect((await page.goto(businessPath))!.status()).toBe(200);
    expect((await page.goto(adPath))!.status()).toBe(200);

    await adminPage.goto("/admin/historico");
    const entries = pageObject(adminPage).getByRole("listitem").filter({ hasText: adProfileFixture.title });
    // Newest first.
    await expect(entries).toContainText([/^Restaurou/u, /^Pediu revisão de/u, /^Ocultou .*Regra: Informações falsas ou enganosas.*Motivo: O telefone publicado é de outra empresa\./u]);
    await capture(adminPage, testInfo, "04-historico");
  }
  finally {
    await admin.close();
  }
});
