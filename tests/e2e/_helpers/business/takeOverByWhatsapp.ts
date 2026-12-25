import { expect, type Page } from "@playwright/test";
import { businessCanonicalPath } from "@tudomacae/advertiser-identity/businessPresentation";
import { deleteProfileFixture } from "../../../_helpers/auth/db/deleteFixtureDocuments";
import { makeRandomString } from "../../../_helpers/makeRandomString";
import { createClaimableProfileFixture } from "../advertiser-profile/profileFixtures";
import { click, waitForHydration } from "../click";
import { pageObject } from "../fixtures/POMs/pageObject";
import { deliverWhatsappMessage } from "./whatsappDelivery";

type Credentials = { email: string; password: string };

/** With text at 200%, nothing passes the edge of a narrow screen. */
async function expectReflow(page: Page) {
  const viewport = page.viewportSize()!;
  await page.evaluate(() => void (document.documentElement.style.fontSize = "200%"));
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: viewport.height });
    await expect.poll(() => page.evaluate(() => [...document.querySelectorAll("main *")].filter(element => element.getBoundingClientRect().right > innerWidth).map(element => element.outerHTML.slice(0, 80)))).toEqual([]);
  }
  await page.evaluate(() => void (document.documentElement.style.fontSize = ""));
  await page.setViewportSize(viewport);
}

/** The session ends while the other proof is half filled; signing in again brings the same request and what was typed. */
async function signInAgain(page: Page, credentials: Credentials) {
  const view = pageObject(page);
  await page.context().clearCookies();
  await expect(view.getByRole("heading", { name: "Você saiu da sua conta" })).toBeFocused({ timeout: 15_000 });
  await expect(view.getByLabel("Seu nome")).toBeHidden();
  await expectReflow(page);

  await click(view.getByRole("button", { name: "Entrar na conta" }));
  const dialog = view.getByRole("dialog");
  await dialog.getByLabel("E-mail", { exact: true }).fill(credentials.email);
  await dialog.getByLabel("Senha", { exact: true }).fill(credentials.password);
  await dialog.getByLabel("Senha", { exact: true }).press("Enter");
  await expect(view.getByRole("heading", { name: "Envie a mensagem para confirmar" })).toBeVisible();
}

/** Publishes a claimable Negócio in `area` and has the signed-in person take it from its WhatsApp. */
export async function takeOverByWhatsapp(page: Page, area: { categoryId: string; subcategoryId: string }, credentials: Credentials) {
  // One long word, which only wraps where the page allows it.
  const title = `PadariaConfirmadaDoCentroDeMacaé${makeRandomString()}`;
  const { id } = await createClaimableProfileFixture({
    title,
    description: "Pães e cafés no centro de Macaé.",
    contacts: [{ number: "22997110001", isWhatsapp: true }],
    activityAreas: [area],
    sourceUrl: "https://example.com/padaria",
  });
  try {
    await confirmFromWhatsapp(page, { id, title, whatsapp: "5522997110001" }, credentials);
  }
  finally {
    await deleteProfileFixture(id);
  }
}

/** The signed-in person asks for the page, leaves, comes back, sends the message from `whatsapp` and reaches the editor. */
async function confirmFromWhatsapp(page: Page, { id, title, whatsapp }: { id: string; title: string; whatsapp: string }, credentials: Credentials) {
  const publicPath = businessCanonicalPath({ id, title });
  const view = pageObject(page);
  await page.goto(`${publicPath}/reivindicar`);
  const confirm = view.getByRole("button", { name: "Confirmar pelo WhatsApp" });
  await waitForHydration(confirm);
  await click(confirm);
  await expect(view.getByRole("heading", { name: "Envie a mensagem para confirmar" })).toBeFocused();
  const conversation = view.getByRole("link", { name: "Abrir a conversa no WhatsApp" });
  const message = new URL(await conversation.getAttribute("href") ?? "").searchParams.get("text") ?? "";

  // Leaving without sending keeps the same request, reachable from the public page.
  await page.goto(publicPath);
  await click(view.getByRole("link", { name: "Acompanhar pedido" }));
  await expect(view.getByText(message)).toBeVisible();
  await expect(view.getByText("Página assumida")).toHaveCount(0);

  // The other proof opens a reviewed request, and the message still settles it on the open page.
  await click(view.getByText("Não uso esse WhatsApp: enviar outra prova"));
  await waitForHydration(view.getByLabel("Seu nome"));
  await view.getByLabel("Seu nome").fill("Ana Souza");
  await signInAgain(page, credentials);
  await expect(view.getByLabel("Seu nome")).toHaveValue("Ana Souza");
  await view.getByLabel("Pelo CNPJ do negócio").check();
  await view.getByLabel("CNPJ do negócio", { exact: true }).fill("11.222.333/0001-81");
  await click(view.getByRole("button", { name: "Enviar pedido" }));
  const underReview = view.getByText("Seu pedido está em análise");
  await expect(underReview).toBeVisible();

  await deliverWhatsappMessage({ from: whatsapp, text: message });
  await expect(view.getByRole("heading", { name: "Página assumida" })).toBeFocused({ timeout: 15_000 });
  await expect(underReview).toHaveCount(0);
  await expectReflow(page);
  await click(view.getByRole("link", { name: "Editar a página" }));
  await expect(page).toHaveURL(new RegExp(`/minha-conta/perfis/${id}/editar`, "u"));

  await page.goto(publicPath);
  await expect(view.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  await expect(view.getByRole("link", { name: /Assumir esta página|Acompanhar pedido/u })).toHaveCount(0);
}
