import type { Page, TestInfo } from "@playwright/test";
import { businessCanonicalPath } from "@tudomacae/advertiser-identity/businessPresentation";
import { moderationRules } from "@tudomacae/advertiser-identity/moderation";
import { expect, test } from "../_helpers/fixtures";
import { pageObject } from "../_helpers/fixtures/POMs/pageObject";
import { installUserSession, signInVerified } from "../_helpers/auth/helpers/authentication";
import { expectEnlargedTextFits } from "../_helpers/expectEnlargedTextFits";
import { expectTextWhole } from "../_helpers/expectTextWhole";
import { expectSelectListFits } from "../_helpers/expectSelectListFits";
import { showAdministratorMail } from "../_helpers/business/administratorMail";
import { setLocalFlag } from "../_helpers/flagship";
import { click, waitForHydration } from "../_helpers/click";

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

// Only the vinext renderer evaluates Flagship flags; see `setLocalFlag`.
test.skip(process.env.E2E_RENDERER !== "vinext", "A moderação depende da flag content-moderation.");
// One word wider than a phone at 200% text.
test.use({ adProfileName: "SupermercadoEPanificadoraDoLitoralNorte" });
test.beforeAll(() => setLocalFlag("content-moderation", "on"));
test.afterAll(() => setLocalFlag("content-moderation", "off"));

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
