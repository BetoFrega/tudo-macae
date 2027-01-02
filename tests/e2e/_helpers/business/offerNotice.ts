import { dirname, join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { workerFixture } from "../../../_helpers/auth/helpers/workerFixture";
import { playwrightTarget } from "../../../../bin/playwrightTarget";
import { confirmDisposableEmail } from "../../../_helpers/auth/helpers/verificationAccounts";
import { RegistrationPage } from "../auth/POMs/RegistrationPage";
import { click, waitForHydration } from "../click";
import { pageObject } from "../fixtures/POMs/pageObject";
import { loginUser } from "../auth/helpers/authentication";
import { expectDialogFitsEnlarged, expectEnlargedTextFits } from "../expectEnlargedTextFits";
import { createAdFixture } from "../ads/createAdFixture";
import { createProfileFixture } from "../advertiser-profile/profileFixtures";
import type { CategorySubcategoryFixture } from "../categories/categories-test-utils";
import { makeRandomString } from "../../../_helpers/makeRandomString";
import { setLocalFlag } from "../flagship";
import type { AdvertiserProfileData } from "@tudomacae/advertiser-identity/model";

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
  await expectDialogFitsEnlarged(page, pageObject(page).getByRole("dialog"), [320, 390]);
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
  await expectDialogFitsEnlarged(page, dialog, [320, 390], screenshot.replace(/\.png$/u, "-320px-texto-200.png"));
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
  await page.setContent(`<main style="font-family:sans-serif;max-width:40rem;margin:1rem"><h1 style="font-size:1.1rem;overflow-wrap:anywhere">${subject}</h1>${mail!.html}</main>`);
  return { text: mail!.text, unsubscribe: link.href };
}

/** The owner signs in, sees the balance in the promotion kit and opens the notice for the Ad from the Ads list. */
export async function ownerOpensNotice(page: Page, credentials: { email: string; password: string }, businessTitle: string, adId: string, screenshotPath: string) {
  await loginUser(page, credentials);
  await page.goto("/minha-conta/perfis");
  const kit = pageObject(page).getByRole("article", { name: businessTitle }).getByRole("region", { name: `Divulgação de ${businessTitle}` });
  await expect(kit.getByText("Saldo: 20 pontos", { exact: true })).toBeVisible();
  await kit.scrollIntoViewIfNeeded();
  await page.screenshot({ path: screenshotPath });
  await page.goto("/minha-conta/anuncios");
  const link = pageObject(page).getByRole("link", { name: "Avisar quem favoritou", exact: true });
  // The Ad card clips what passes its edge, so the label itself must fit its button at 200% text.
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => link.evaluate(node => node.scrollWidth - node.clientWidth), `${width}px label`).toBeLessThanOrEqual(0);
    await link.scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(dirname(screenshotPath), `22b-avisar-${width}px-texto-200.png`) });
  }
  await page.evaluate(() => {
    document.documentElement.style.removeProperty("font-size");
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await click(link);
  await expect(page).toHaveURL(new RegExp(`/minha-conta/anuncios/${adId}/avisar$`, "u"));
  await expect(pageObject(page).getByRole("main").getByText("Vão receber", { exact: true })).toBeVisible();
  await expectEnlargedTextFits(page, [320, 390], async (width) => {
    if (width !== 320) return;
    await pageObject(page).getByRole("main").getByText(/^Mande um e-mail/u).scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(dirname(screenshotPath), "22c-pagina-do-aviso-320px-texto-200.png") });
  });
}

/** After a send, the same Ad cannot be announced again and offers no button; an Ad the owner lacks is not found. */
export async function noticeHappensOncePerAd(page: Page, capture: (name: string) => Promise<void>) {
  const notice = pageObject(page).getByRole("main");
  await page.reload();
  await expect(notice.getByText(/^Você já avisou quem favoritou sobre este anúncio\./u)).toBeVisible();
  await expect(notice.getByRole("button", { name: /^Avisar \d/u })).toHaveCount(0);
  await capture("26-anuncio-ja-avisado");
  await page.goto("/minha-conta/anuncios/anuncio-inexistente/avisar");
  await expect(pageObject(page).getByRole("heading", { name: "Página não encontrada", exact: true }).filter({ visible: true })).toBeVisible();
}

/** The mail's link asks before revoking; the result reaches screen readers and Preferências shows offers off. */
export async function unsubscribeThroughMailLink(page: Page, link: string, capture: (name: string) => Promise<void>) {
  await page.goto(link);
  await expect(pageObject(page).getByRole("heading", { name: "Parar de receber ofertas", exact: true })).toBeVisible();
  await capture("28-parar-de-receber");
  // Screen readers announce the result only through a live region already on the page.
  const status = await pageObject(page).getByRole("status").filter({ hasText: "Parar de receber ofertas" }).elementHandle();
  await click(await waitForHydration(pageObject(page).getByRole("button", { name: "Não quero mais receber ofertas", exact: true })));
  await expect(pageObject(page).getByRole("heading", { name: "Pronto, você não vai mais receber ofertas", exact: true })).toBeVisible();
  expect(await status?.evaluate(node => node.isConnected && node.textContent)).toContain("Pronto, você não vai mais receber ofertas");
  await expect(page).toHaveTitle(/^Pronto, você não vai mais receber ofertas/u);
  await capture("29-ofertas-desligadas");
  await page.goto("/minha-conta/preferencias");
  await expect(pageObject(page).getByRole("switch", { name: "Receber ofertas e promoções por e-mail" })).toHaveAttribute("aria-checked", "false");
  await expectEnlargedTextFits(page, [320, 390], async (width) => {
    if (width === 320) await capture("31-preferencias-320px-texto-200");
  });
  await capture("30-preferencias-ofertas-desligadas");
}

type Credentials = Parameters<typeof createProfileFixture>[0];

/** "Trilhas" referred the owner's "Bolos", and "Bolos" referred "Pães": the owner earns 20 points once "Pães" publishes. */
export async function seedNoticeBusinesses(ownerCredentials: Credentials, otherCredentials: Credentials, category: CategorySubcategoryFixture) {
  const area = { categoryId: category.category.id, subcategoryId: category.subcategory.id };
  const contacts = [{ number: "22999990000", isWhatsapp: true }];
  const referrerId = await createProfileFixture(otherCredentials, { title: `Trilhas ${makeRandomString()}`, description: "Guia de trilhas.", contacts, activityAreas: [area] });
  const owner = { title: `Bolos ${makeRandomString()}` };
  const ownerId = await createProfileFixture(ownerCredentials, { ...owner, description: "Bolos caseiros por encomenda.", contacts, activityAreas: [area], referredBy: referrerId });
  const invitedId = await createProfileFixture(otherCredentials, { title: `Pães ${makeRandomString()}`, description: "Pães.", contacts, activityAreas: [area], referredBy: ownerId });
  return { referrerId, ownerId, invitedId, owner };
}

/** Publishes the invited Business's Ad, which credits the owner, and returns the owner's new Ad to announce. */
// A valid title with no spaces is the worst case for reflow at 200% text: it must wrap anywhere.
export const noticeAdTitle = "BolodepotedeninhocomNutellaemorangosfrescosdoverão";

export async function publishNoticeAds(ownerCredentials: Credentials, otherCredentials: Credentials, category: CategorySubcategoryFixture, { ownerId, invitedId }: { ownerId: string; invitedId: string }) {
  await createAdFixture(otherCredentials, category, { id: invitedId } as AdvertiserProfileData, { title: "Pão de queijo", text: "Fornada diária." }, true);
  return await createAdFixture(ownerCredentials, category, { id: ownerId } as AdvertiserProfileData, { title: noticeAdTitle, text: "Novo sabor, 250 ml." }, true);
}

/** Opens the notice mail, checks it links the Ad with campaign tags and returns its unsubscribe link. */
export async function readNoticeMail(page: Page, email: string, subject: string, adId: string, screenshotPath: string) {
  const mail = await showOfferNoticeMail(page, email, subject);
  expect(mail.text).toContain(`/anuncio/${adId}/`);
  expect(mail.text).toContain("utm_source=aviso-favoritos&utm_medium=email");
  await page.screenshot({ path: screenshotPath, fullPage: true });
  await expectEnlargedTextFits(page, [320, 390], async (width) => {
    if (width === 320) await page.screenshot({ path: screenshotPath.replace(/\.png$/u, "-320px-texto-200.png"), fullPage: true });
  });
  return mail.unsubscribe;
}

/** The owner's own copy of the notice: marked as a copy and with no "parar de receber" link. */
export async function readOwnerCopy(page: Page, email: string, subject: string, screenshotPath: string) {
  const copy = `Cópia: ${subject}`;
  let mail: { subject: string; text: string; html: string } | null = null;
  await expect.poll(async () => (mail = await workerFixture<typeof mail>("/mail", { email, subject: copy }))?.subject).toBe(copy);
  expect(mail!.text).toContain("Esta é a sua cópia do aviso enviado a quem favoritou");
  expect(mail!.text).not.toContain("/ofertas/parar/");
  await page.setContent(`<main style="font-family:sans-serif;max-width:40rem;margin:1rem"><h1 style="font-size:1.1rem;overflow-wrap:anywhere">${copy}</h1>${mail!.html}</main>`);
  await page.screenshot({ path: screenshotPath, fullPage: true });
}

/** With the store closed, Preferências stays open, and in the account menu, only so an account that consented can still revoke. */
export async function preferencesWithStoreClosed(page: Page, granted: boolean) {
  setLocalFlag("business-points-store", "off");
  try {
    await page.goto("/");
    const answered = page.waitForResponse(response => new URL(response.url()).pathname === "/api/autenticacao/ofertas/consentimento");
    await click(await waitForHydration(page.getByRole("button", { name: "Minha conta", exact: true })));
    await answered;
    const link = page.getByRole("link", { name: "Preferências", exact: true });
    if (granted) {
      await expect(link).toBeVisible();
      await page.screenshot({ path: test.info().outputPath("journey/32-menu-com-preferencias.png"), animations: "disabled" });
      await click(link);
      await expect(page).toHaveURL(/\/minha-conta\/preferencias$/u);
    }
    else {
      await expect(link).toHaveCount(0);
      await page.goto("/minha-conta/preferencias");
    }
    if (granted) {
      const offers = pageObject(page).getByRole("switch", { name: "Receber ofertas e promoções por e-mail" });
      await expect(offers).toHaveAttribute("aria-checked", "true");
      await expect(offers).toBeEnabled();
    }
    else {
      await expect(pageObject(page).getByRole("heading", { level: 1, name: "Página não encontrada" })).toBeVisible();
    }
  }
  finally {
    setLocalFlag("business-points-store", "on");
  }
}
