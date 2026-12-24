import { expect, type Page } from "@playwright/test";
import { workerFixture } from "../../../_helpers/auth/helpers/workerFixture";

/** Shows the recipient's copy of `subject` as a mail client renders its HTML, then hands the page to `capture`. */
export async function showAdministratorMail(page: Page, email: string, subject: string, capture: () => Promise<void>, link = "/admin/reivindicacoes?pedido=") {
  let mail: { subject: string; text: string; html: string } | null = null;
  await expect.poll(async () => (mail = await workerFixture<typeof mail>("/mail", { email, subject }))?.subject).toBe(subject);
  expect(mail!.text).toContain(link);
  await page.setContent(`<main style="font-family:sans-serif;max-width:40rem;margin:2rem"><h1 style="font-size:1.1rem">${subject}</h1>${mail!.html}</main>`);
  await capture();
}
