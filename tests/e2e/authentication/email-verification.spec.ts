import { pageObject } from "../_helpers/fixtures/POMs/pageObject";
import { test, expect } from "../_helpers/fixtures/readonly-category-test";
import { click, waitForHydration } from "../_helpers/click";
import { readDisposableVerificationLink } from "../../_helpers/auth/helpers/verificationAccounts";

// Native action links must not become trace, screenshot or video artifacts.
test.use({ trace: "off", screenshot: "off", video: "off" });

test("cadastro confirma por link nativo e retoma a publicação sem publicar automaticamente", async ({ page, browser, verifiedUserCredentials, unregisteredCredentials, registrationPage, createAdPage, categoryFixture }, testInfo) => {
  await page.goto("/publicar");
  const title = `Anúncio verificado ${Date.now()}`;
  await createAdPage.fillTitle(title);
  await createAdPage.selectCategory(categoryFixture.category.name);
  await createAdPage.selectSubcategory(categoryFixture.subcategory.name);
  await createAdPage.fillAdText("Uma bicicleta conservada para passeios em Macaé.");
  await createAdPage.submit();
  await registrationPage.switchToRegistration();
  await registrationPage.register(unregisteredCredentials.email, unregisteredCredentials.password);
  await expect(pageObject(page).getByRole("textbox", { name: "Nome do anunciante" })).toBeVisible();
  await waitForHydration(pageObject(page).getByRole("textbox", { name: "Nome do anunciante" }));
  await pageObject(page).getByRole("textbox", { name: "Nome do anunciante" }).fill("Ana de Macaé");
  await pageObject(page).getByRole("textbox", { name: "Telefone 1" }).fill("22999999999");
  await pageObject(page).getByRole("radio", { name: "Meu perfil pessoal", exact: true }).check();
  await click(pageObject(page).getByRole("button", { name: "Criar perfil", exact: true }));
  await expect(pageObject(page).getByRole("button", { name: "Publicar anúncio", exact: true })).toBeDisabled();
  const publication = new URL(page.url()).searchParams.get("publication")!;
  await click(pageObject(page).getByRole("complementary", { name: "Pendência da conta" }).getByRole("link", { name: "Verificar e-mail" }));
  await expect(pageObject(page).getByRole("heading", { name: "Confirme seu e-mail" })).toBeVisible();
  await expect(pageObject(page).getByRole("region", { name: "Confirme seu e-mail", exact: true }).getByText(unregisteredCredentials.email, { exact: true })).toBeVisible();
  await expect(pageObject(page).getByRole("status").filter({ hasText: /E-mail enviado|Link disponível no console/ })).toBeVisible();
  const link = await readDisposableVerificationLink(unregisteredCredentials.email, { publication });
  const separate = await browser.newContext({ baseURL: new URL(page.url()).origin });
  try {
    const confirmation = await separate.newPage();
    // Evaluate keeps the credential out of Playwright navigation step titles.
    await confirmation.goto(new URL("/minha-conta/acao", page.url()).href);
    await confirmation.evaluate(url => window.location.assign(url), link);
    await expect(pageObject(confirmation).getByRole("heading", { name: "E-mail confirmado", exact: true })).toBeVisible();
    // Capture only the redacted, synthetic confirmation state; never the action URL.
    expect(new URL(confirmation.url()).search).toBe("");
    for (const width of [1280, 1440, 390]) {
      await confirmation.setViewportSize({ width, height: 844 });
      const capture = testInfo.outputPath(`confirmation-${width}.png`);
      await confirmation.screenshot({ path: capture, fullPage: true });
      await testInfo.attach(`confirmed email, ${width}px`, { path: capture, contentType: "image/png" });
    }
    await click(pageObject(confirmation).getByRole("link", { name: "Continuar publicação" }));
    await click(pageObject(confirmation).getByRole("button", { name: "Entrar na minha conta" }));
    await pageObject(confirmation).getByRole("textbox", { name: "E-mail" }).fill(verifiedUserCredentials.email);
    await pageObject(confirmation).getByRole("textbox", { name: "Senha" }).fill(verifiedUserCredentials.password);
    await click(pageObject(confirmation).getByRole("button", { name: "Entrar", exact: true }));
    await expect(pageObject(confirmation).getByRole("button", { name: "Minha conta", exact: true })).toBeVisible();
    await confirmation.goto(new URL(`/minha-conta/verificar-email?publication=${publication}`, page.url()).href);
    await expect(pageObject(confirmation).getByRole("heading", { name: "E-mail confirmado", exact: true })).toBeVisible();
    await expect(pageObject(confirmation).getByRole("link", { name: "Ir para minha conta", exact: true })).toHaveAttribute("href", "/minha-conta/anuncios");
    await expect(pageObject(confirmation).getByRole("link", { name: "Continuar publicação" })).toHaveCount(0);
  }
  finally { await separate.close(); }
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(pageObject(page).getByRole("heading", { name: "E-mail confirmado", exact: true })).toBeVisible();
  await expect(pageObject(page).getByRole("complementary", { name: "Pendência da conta" })).not.toContainText("Confirme seu e-mail");
  await expect(pageObject(page).getByRole("complementary", { name: "Pendência da conta" })).toContainText("1 anúncio com publicação pendente.");
  await click(pageObject(page).getByRole("link", { name: "Continuar publicação" }));
  await expect(pageObject(page).getByRole("button", { name: "Publicar anúncio", exact: true })).toBeEnabled();
  await expect(pageObject(page).getByRole("heading", { name: "Seu anúncio está publicado" })).toHaveCount(0);
  await click(pageObject(page).getByRole("button", { name: "Publicar anúncio", exact: true }));
  await expect(pageObject(page).getByRole("heading", { name: "Seu anúncio está publicado" })).toBeVisible();
});

test("corrige o e-mail com senha e aplica o link nativo antes de trocar o acesso", async ({ page, userCredentials, authentication }) => {
  await authentication.login(userCredentials);
  await page.goto("/minha-conta/verificar-email");
  expect(new URL(page.url()).search).toBe("");
  await click(pageObject(page).getByText("Corrigir meu e-mail", { exact: true }));
  const corrected = `corrected-${userCredentials.email}`;
  await pageObject(page).getByRole("textbox", { name: "Novo e-mail" }).fill(corrected);
  await pageObject(page).getByLabel("Senha atual").fill(userCredentials.password);
  await click(pageObject(page).getByRole("button", { name: /Enviar para o novo e-mail|Gerar link para o novo e-mail/ }));
  await expect(pageObject(page).getByText(/O novo endereço só valerá após confirmar/)).toBeVisible();
  await expect(pageObject(page).getByRole("region", { name: "Confirme seu e-mail", exact: true }).getByText(userCredentials.email, { exact: true })).toBeVisible();
  const link = await readDisposableVerificationLink(userCredentials.email, { newEmail: corrected });
  await page.evaluate(url => window.location.assign(url), link);
  await expect(pageObject(page).getByRole("heading", { name: "E-mail confirmado", exact: true })).toBeVisible();
  await authentication.login({ email: corrected, password: userCredentials.password });
  await page.goto("/minha-conta/verificar-email");
  await expect(pageObject(page).getByRole("heading", { name: "E-mail confirmado", exact: true })).toBeVisible();
  expect(new URL(page.url()).search).toBe("");
});
