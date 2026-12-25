import type { Page } from "@playwright/test";
import { expect, test } from "../_helpers/fixtures";
import { pageObject } from "../_helpers/fixtures/POMs/pageObject";
import { installUserSession } from "../_helpers/auth/helpers/authentication";
import { showAdministratorMail } from "../_helpers/business/administratorMail";
import { captureJourney } from "../_helpers/business/captureJourney";
import { deliverWhatsappMessage } from "../_helpers/business/whatsappDelivery";
import { click, waitForHydration } from "../_helpers/click";
import { expectEnlargedTextFits } from "../_helpers/expectEnlargedTextFits";
import { setLocalFlag } from "../_helpers/flagship";

// Only the vinext renderer evaluates Flagship flags; see `setLocalFlag`.
test.skip(process.env.E2E_RENDERER !== "vinext", "As mensagens dependem da flag whatsapp-support-inbox.");
test.beforeAll(() => setLocalFlag("whatsapp-support-inbox", "on"));
test.afterAll(() => setLocalFlag("whatsapp-support-inbox", "off"));

/** A Brazilian mobile number of its own per run; the fixture's Meta refuses the ones that end in 0000. */
const newNumber = () => `55229${String(Math.floor(Math.random() * 9999) + 1).padStart(4, "0")}${String(Math.floor(Math.random() * 9999) + 1).padStart(4, "0")}`;

const messages = (page: Page) => pageObject(page).getByRole("list", { name: "Mensagens" }).getByRole("listitem");

async function answer(page: Page, text: string) {
  await (await waitForHydration(pageObject(page).getByLabel("Sua resposta"))).fill(text);
  await click(pageObject(page).getByRole("button", { name: "Enviar resposta" }));
}

test("administrador é avisado, lê a mensagem do WhatsApp, responde e apaga a conversa", async ({ page, adminUserCredentials }, testInfo) => {
  const person = `Ana ${testInfo.testId}`;
  await deliverWhatsappMessage({ from: newNumber(), name: person, text: "Bom dia! Como coloco minha loja no site?" });
  await showAdministratorMail(page, adminUserCredentials.email, "Nova mensagem no WhatsApp do Tudo Macaé", () => captureJourney(page, testInfo, "01-email"), "/admin/mensagens/");

  await installUserSession(page, adminUserCredentials);
  await page.goto("/admin/mensagens");
  await expect(pageObject(page).getByRole("link", { name: /^Mensagens \d+ conversas? esperando resposta$/u })).toBeVisible();
  await captureJourney(page, testInfo, "02-lista");
  await click(pageObject(page).getByRole("link", { name: person, exact: true }));
  await expect(messages(page)).toHaveCount(1);
  await expectEnlargedTextFits(page, [320, 390]);

  await answer(page, "Bom dia, Ana! Entre com seu e-mail e toque em Anunciar. É grátis.");
  await expect(pageObject(page).getByRole("status").filter({ hasText: "Resposta enviada." })).toBeVisible();
  await expect(messages(page).filter({ hasText: "É grátis." })).toContainText("Enviada");
  await expect(pageObject(page).getByText("Ninguém espera resposta.", { exact: true })).toBeVisible();
  await expect(pageObject(page).getByLabel("Sua resposta")).toHaveValue("");
  await captureJourney(page, testInfo, "03-respondida");

  await click(pageObject(page).getByRole("button", { name: "Apagar conversa" }));
  await click(pageObject(page).getByRole("dialog").getByRole("button", { name: "Apagar", exact: true }));
  await expect(pageObject(page).getByText("A conversa foi apagada.", { exact: true })).toBeVisible();
  await expect(pageObject(page).getByRole("link", { name: person, exact: true })).toHaveCount(0);
});

test("resposta recusada fica no campo, e depois de 24 horas não há como responder", async ({ page, adminUserCredentials }, testInfo) => {
  await installUserSession(page, adminUserCredentials);
  const refused = `Bia ${testInfo.testId}`;
  await deliverWhatsappMessage({ from: newNumber().replace(/\d{4}$/u, "0000"), name: refused, text: "Oi!" });
  await page.goto("/admin/mensagens");
  await click(pageObject(page).getByRole("link", { name: refused, exact: true }));
  await answer(page, "Oi, Bia!");
  await expect(pageObject(page).getByRole("alert").filter({ hasText: "O WhatsApp recusou a resposta." })).toBeVisible();
  await expect(pageObject(page).getByLabel("Sua resposta")).toHaveValue("Oi, Bia!");
  await expect(messages(page).filter({ hasText: "Oi, Bia!" })).toContainText("Não entregue");

  await click(pageObject(page).getByRole("button", { name: "Não precisa de resposta" }));
  await expect(pageObject(page).getByText("Ninguém espera resposta.", { exact: true })).toBeVisible();

  const late = `Caio ${testInfo.testId}`;
  await deliverWhatsappMessage({ from: newNumber(), name: late, minutesAgo: 25 * 60, content: { type: "audio", audio: { id: "1" } } });
  await page.goto("/admin/mensagens");
  await click(pageObject(page).getByRole("link", { name: late, exact: true }));
  await expect(messages(page)).toContainText(["Enviou um áudio"]);
  await expect(pageObject(page).getByText(/esse prazo terminou/u)).toBeVisible();
  await expect(pageObject(page).getByLabel("Sua resposta")).toHaveCount(0);
});
