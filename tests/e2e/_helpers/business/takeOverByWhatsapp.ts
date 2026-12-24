import { expect, type Page } from "@playwright/test";
import { businessCanonicalPath } from "@tudomacae/advertiser-identity/businessPresentation";
import { click, waitForHydration } from "../click";
import { pageObject } from "../fixtures/POMs/pageObject";
import { deliverWhatsappMessage } from "./whatsappDelivery";

/** The signed-in person asks for the page, leaves, comes back, sends the message from `whatsapp` and reaches the editor. */
export async function takeOverByWhatsapp(page: Page, { id, title, whatsapp }: { id: string; title: string; whatsapp: string }) {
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

  await deliverWhatsappMessage({ from: whatsapp, text: message });
  await expect(view.getByRole("heading", { name: "Página assumida" })).toBeFocused({ timeout: 15_000 });
  await click(view.getByRole("link", { name: "Editar a página" }));
  await expect(page).toHaveURL(new RegExp(`/minha-conta/perfis/${id}/editar`, "u"));

  await page.goto(publicPath);
  await expect(view.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  await expect(view.getByRole("link", { name: /Assumir esta página|Acompanhar pedido/u })).toHaveCount(0);
}
