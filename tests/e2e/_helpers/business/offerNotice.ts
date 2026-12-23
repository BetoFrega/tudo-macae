import { expect, type Page } from "@playwright/test";
import { workerFixture } from "../../../_helpers/auth/helpers/workerFixture";
import { playwrightTarget } from "../../../../bin/playwrightTarget";
import { confirmDisposableEmail } from "../../../_helpers/auth/helpers/verificationAccounts";
import { RegistrationPage } from "../auth/POMs/RegistrationPage";
import { click, waitForHydration } from "../click";
import { pageObject } from "../fixtures/POMs/pageObject";

/**
 * A visitor taps Favoritar on the Business page, creates the account in the modal with the
 * offers opt-in checked, confirms the address and ends with the Business favorited.
 * `capture` runs while the filled form is on screen.
 */
export async function signUpAcceptingOffersAndFavorite(page: Page, credentials: { email: string; password: string }, businessPath: string, capture: () => Promise<void>) {
  await page.goto(businessPath);
  const main = pageObject(page).getByRole("main");
  await click(await waitForHydration(main.getByRole("button", { name: "Favoritar", exact: true })));
  const registration = new RegistrationPage(page);
  await registration.switchToRegistration();
  await registration.fillEmail(credentials.email);
  await registration.fillPassword(credentials.password);
  await registration.acceptTerms();
  const optIn = pageObject(page).getByRole("checkbox", { name: "Desejo receber comunicações de ofertas e promoções", exact: true });
  await expect(optIn).not.toBeChecked();
  await optIn.check();
  await capture();
  await registration.submit();
  await expect(pageObject(page).getByRole("button", { name: "Minha conta" })).toBeVisible();
  await confirmDisposableEmail(credentials.email);
  await page.goto(businessPath);
  const favorite = await waitForHydration(main.getByRole("button", { name: /^Favorit/u }));
  // Signing up from Favoritar may already have saved the favorite.
  if (await favorite.getAttribute("aria-pressed") === "false") await click(favorite);
  await expect(main.getByRole("button", { name: "Favoritado", exact: true })).toHaveAttribute("aria-pressed", "true");
}

/** Opens the notice dialog for `people` at 10 points, saves its screenshot at `screenshot` and confirms; returns the result. */
export async function confirmOfferNotice(page: Page, people: string, screenshot: string) {
  const notice = pageObject(page).getByRole("main");
  await click(await waitForHydration(notice.getByRole("button", { name: `Avisar ${people} por 10 pontos`, exact: true })));
  const dialog = pageObject(page).getByRole("dialog", { name: `Avisar ${people} por 10 pontos?` });
  await expect(dialog).toContainText("Seu saldo fica em 10 pontos");
  await dialog.evaluate(element => Promise.all(element.getAnimations({ subtree: true }).map(animation => animation.finished)));
  await page.screenshot({ path: screenshot });
  await click(dialog.getByRole("button", { name: "Avisar agora", exact: true }));
  return notice.getByRole("status");
}

/** Waits for the new-ad notice `subject` sent to `email`, shows its HTML as a mail client would and returns its text and its "parar de receber" link on the test origin. */
export async function showOfferNoticeMail(page: Page, email: string, subject: string) {
  let mail: { subject: string; text: string; html: string } | null = null;
  await expect.poll(async () => (mail = await workerFixture<typeof mail>("/mail", { email, subject }))?.subject).toBe(subject);
  const link = new URL(mail!.text.match(/https?:\/\/\S+\/ofertas\/parar\/\S+/u)![0]);
  const origin = new URL(playwrightTarget().origin);
  link.protocol = origin.protocol;
  link.host = origin.host;
  await page.setContent(`<main style="font-family:sans-serif;max-width:40rem;margin:1rem"><h1 style="font-size:1.1rem">${subject}</h1>${mail!.html}</main>`);
  return { text: mail!.text, unsubscribe: link.href };
}
