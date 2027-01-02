import { expect, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import { loginUser } from "../auth/helpers/authentication";
import { click, waitForHydration } from "../click";
import { pageObject } from "../fixtures/POMs/pageObject";

export async function invitationPreviewNamesReferrer(request: APIRequestContext, referrerId: string, invitation: string) {
  const preview = await (await request.get(`/negocios?indicacao=${referrerId}`, { headers: { "user-agent": "WhatsApp/2.23.20.0" } })).text();
  const head = preview.slice(0, preview.indexOf("</head>"));
  expect(head).toContain(`<meta property="og:title" content="${invitation}"/>`);
  expect(head).toMatch(/<link rel="canonical" href="[^"?]*\/negocios"\/>/u);
}

export async function bannerLeadsToSearchAndSignIn(page: Page, invitation: string, credentials: { email: string; password: string }) {
  const banner = pageObject(page).getByRole("region", { name: invitation, exact: true });
  const register = await waitForHydration(banner.getByRole("button", { name: "Cadastrar meu negócio", exact: true }));
  await expect(register).toBeInViewport({ ratio: 1 });
  await banner.getByRole("link", { name: "Procure pelo nome", exact: true }).focus();
  await page.keyboard.press("Enter");
  const search = pageObject(page).getByRole("main").getByRole("searchbox", { name: "O que você procura?", exact: true });
  await expect(search).toBeFocused();
  await expect(search).toBeInViewport({ ratio: 1 });

  await click(register);
  const dialog = pageObject(page).getByRole("dialog");
  await click(dialog.getByRole("button", { name: "Já tem conta? Fazer login", exact: true }));
  await dialog.getByLabel("E-mail", { exact: true }).fill(credentials.email);
  await dialog.getByLabel("Senha", { exact: true }).fill(credentials.password);
  await click(dialog.getByRole("button", { name: "Entrar", exact: true }));
  await expect(page).toHaveURL(/\/minha-conta\/perfis\/novo\?origem=catalogo&entrada=referral$/u);
}

export async function arriveThroughInvite(page: Page, referrerId: string) {
  await page.goto(`/negocios?indicacao=${referrerId}&utm_source=whatsapp&utm_medium=indicacao&utm_campaign=convite-negocio`);
  await expect(pageObject(page).getByRole("main")).toBeVisible();
  expect((await page.context().cookies()).find(cookie => cookie.name === "indicacao")).toMatchObject({ value: referrerId, httpOnly: true });
}

export async function referrerSeesPoints(browser: Browser, origin: string, credentials: { email: string; password: string }, businessTitle: string) {
  const guide = await browser.newContext({ baseURL: origin });
  try {
    const guidePage = await guide.newPage();
    await loginUser(guidePage, credentials);
    await guidePage.goto("/minha-conta/perfis");
    await expect(pageObject(guidePage).getByRole("region", { name: `Próximos passos de ${businessTitle}` }).getByText("10 pontos", { exact: true })).toBeVisible();
  }
  finally { await guide.close(); }
}
