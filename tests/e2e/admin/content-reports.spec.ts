import type { Page, TestInfo } from "@playwright/test";
import { businessCanonicalPath } from "@tudomacae/advertiser-identity/businessPresentation";
import { expect, test } from "../_helpers/fixtures";
import { pageObject } from "../_helpers/fixtures/POMs/pageObject";
import { installUserSession, signInVerified } from "../_helpers/auth/helpers/authentication";
import { expectEnlargedTextFits } from "../_helpers/expectEnlargedTextFits";
import { showAdministratorMail } from "../_helpers/business/administratorMail";
import { passTheRemovalDeadline, seedPhotos } from "../_helpers/moderation/reportedPhotos";
import { click, waitForHydration } from "../_helpers/click";
import { deleteProfileFixture } from "../../_helpers/auth/db/deleteFixtureDocuments";
import { createClaimableProfileFixture } from "../_helpers/advertiser-profile/profileFixtures";
import type { CategorySubcategoryFixture } from "../_helpers/categories/categories-test-utils";

async function capture(page: Page, testInfo: TestInfo, name: string) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await testInfo.attach(name, { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });
}

async function openReport(page: Page, path: string) {
  await page.goto(path);
  await click(await waitForHydration(pageObject(page).getByRole("link", { name: "Denunciar" })));
  await expect(pageObject(page).getByRole("heading", { name: /^Denunciar “/u, level: 1 })).toBeVisible();
}

/** Every photo box shows its picture, not a broken one. */
async function expectPhotosLoaded(page: Page, count: number) {
  await expect(pageObject(page).getByRole("img", { name: /^Foto \d$/u })).toHaveCount(count);
  for (let number = 1; number <= count; number += 1) {
    const picture = pageObject(page).getByRole("img", { name: `Foto ${number}`, exact: true });
    await expect.poll(() => picture.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
  }
}

/** The cached page catches up within a minute; the photo's address refuses it from the removal on. */
async function expectMarkedPhotoGone(page: Page, path: string) {
  await expect.poll(async () => {
    expect((await page.goto(path))!.status()).toBe(200);
    return /fotos(\/|%2F)photo-0/u.test(await page.content());
  }, { timeout: 150_000, intervals: [15_000] }).toBe(false);
}

async function expectClaimLink(page: Page, testInfo: TestInfo, { category, subcategory }: CategorySubcategoryFixture) {
  const { id } = await createClaimableProfileFixture({
    title: `Padaria sem dono ${Date.now()}`, description: "Pães e cafés no centro de Macaé.", contacts: [{ number: "22997110001", isWhatsapp: true }],
    activityAreas: [{ categoryId: category.id, subcategoryId: subcategory.id }], sourceUrl: "https://example.com/padaria",
  });
  try {
    await page.goto(`/denunciar?negocio=${id}`);
    await (await waitForHydration(pageObject(page).getByRole("radio", { name: "Esse negócio é meu" }))).check();
    await expect(pageObject(page).getByRole("link", { name: "Assumir esta página" })).toBeVisible();
    await expect(pageObject(page).getByRole("button", { name: "Enviar denúncia" })).toBeVisible();
    await capture(page, testInfo, "03b-assumir-esta-pagina");
    await expectEnlargedTextFits(page, [320, 390]);
    await page.setViewportSize({ width: 390, height: 844 });
  }
  finally {
    await deleteProfileFixture(id);
  }
}

// Signing in must not become a trace or video artifact.
test.use({ trace: "off", video: "off" });
test.setTimeout(420_000);
// Only the vinext renderer evaluates Flagship flags; `e2e-stack.mjs` keeps on the two that these journeys need.
test.skip(process.env.E2E_RENDERER !== "vinext", "A moderação e a denúncia dependem de flags.");

test("a notificação de imagem íntima tira só as fotos marcadas depois do prazo, e o administrador decide foto a foto (TDM-020 v3, TDM-021 v3, TDM-053 v2)", async ({
  browser, page, userCredentials, adminUserCredentials, adProfileFixture, adFixture, categoryFixture,
}, testInfo) => {
  const businessPath = businessCanonicalPath({ id: adProfileFixture.id, title: adProfileFixture.title });
  const adPath = `/anuncio/${adFixture.id}/${adFixture.slug}`;
  await seedPhotos(page, { kind: "profile", id: adProfileFixture.id }, [["Fachada da loja", "#1d4ed8"]]);
  await seedPhotos(page, { kind: "ad", id: adFixture.id }, [["Foto íntima (teste)", "#b91c1c"], ["Produto à venda", "#15803d"]]);
  const admin = await browser.newContext();
  // The owner keeps seeing every photo, so what left the site is checked without a session.
  const visitor = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await openReport(page, adPath);
    await (await waitForHydration(pageObject(page).getByRole("radio", { name: "Suspeita de golpe" }))).check();
    await pageObject(page).getByRole("radio", { name: /Sem me identificar/u }).check();
    await pageObject(page).getByLabel("O que está errado?").fill("Pediu depósito antes de mostrar o produto.");
    await capture(page, testInfo, "01-visitante-denuncia");
    await click(pageObject(page).getByRole("button", { name: "Enviar denúncia" }));
    await expect(pageObject(page).getByRole("heading", { name: "Denúncia enviada" })).toBeVisible();
    await capture(page, testInfo, "02-visitante-enviou");
    await showAdministratorMail(page, adminUserCredentials.email, "Denúncia urgente no Tudo Macaé: Suspeita de golpe", () => capture(page, testInfo, "03-email-do-administrador"), "/admin/denuncias");

    await signInVerified(page, userCredentials);
    await expectClaimLink(page, testInfo, categoryFixture);
    await openReport(page, businessPath);
    await (await waitForHydration(pageObject(page).getByRole("radio", { name: "Esse negócio é meu" }))).check();
    // A page that its own business administers has nothing to assume.
    await expect(pageObject(page).getByRole("link", { name: "Assumir esta página" })).toHaveCount(0);
    await (await waitForHydration(pageObject(page).getByRole("radio", { name: "Imagem íntima publicada sem autorização" }))).check();
    await pageObject(page).getByRole("radio", { name: /Com meu nome e e-mail/u }).check();
    await pageObject(page).getByLabel("Seu nome").fill("Ana Souza");
    await pageObject(page).getByLabel("O que está errado?").fill("A segunda foto é minha e eu não autorizei.");
    await expectPhotosLoaded(page, 3);
    await click(pageObject(page).getByRole("button", { name: "Enviar denúncia" }));
    await expect(pageObject(page).getByRole("main")).toContainText("Marque pelo menos uma foto.");
    await capture(page, testInfo, "04-sem-marcar");
    await pageObject(page).getByRole("checkbox", { name: "Marcar a foto 1" }).check();
    await pageObject(page).getByRole("checkbox", { name: "Marcar a foto 2" }).check();
    await capture(page, testInfo, "04b-fotos-marcadas");
    await expectEnlargedTextFits(page, [320, 390]);
    await click(pageObject(page).getByRole("button", { name: "Enviar denúncia" }));
    await expect(pageObject(page).getByText("Enviamos uma confirmação para o seu e-mail.")).toBeVisible();
    await capture(page, testInfo, "05-enviada-com-prazo");
    // Nothing leaves before the deadline.
    const visitorPage = await visitor.newPage();
    await visitorPage.goto(adPath);
    await expect(pageObject(visitorPage).getByRole("main").getByRole("img", { name: /Foto|Anúncio|Test Ad Title/u })).not.toHaveCount(0);
    await capture(visitorPage, testInfo, "06-antes-do-prazo");

    const adminPage = await admin.newPage();
    await adminPage.setViewportSize({ width: 390, height: 844 });
    await installUserSession(adminPage, adminUserCredentials);
    await adminPage.goto("/admin/denuncias");
    const queue = pageObject(adminPage).getByRole("main").getByRole("listitem");
    const business = queue.filter({ hasText: adProfileFixture.title });
    await expect(business).toContainText("saem do site sozinhas depois de");
    await expectPhotosLoaded(adminPage, 2);
    await capture(adminPage, testInfo, "07-fila-com-prazo");

    await passTheRemovalDeadline();
    await expectMarkedPhotoGone(visitorPage, adPath);
    await capture(visitorPage, testInfo, "08-depois-do-prazo");
    await expectMarkedPhotoGone(visitorPage, businessPath);
    // The card of the ad moves on to the photo that stays.
    const card = pageObject(visitorPage).getByRole("img", { name: adFixture.title });
    await card.scrollIntoViewIfNeeded();
    await expect.poll(() => card.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
    await capture(visitorPage, testInfo, "08b-pagina-sem-a-foto");
    await showAdministratorMail(page, userCredentials.email, `Retiramos fotos do negócio “${adProfileFixture.title}” no Tudo Macaé`, () => capture(page, testInfo, "09-email-do-dono"), "privacidade@tudomacae.com.br");

    await adminPage.goto("/admin/denuncias");
    await expectPhotosLoaded(adminPage, 2);
    // The first marked photo goes back; the second stays off.
    await (await waitForHydration(business.getByRole("checkbox", { name: "Tirar a foto 1" }))).uncheck();
    await business.getByLabel("Motivo", { exact: true }).fill("A fachada não é imagem íntima.");
    await capture(adminPage, testInfo, "10-decisao-foto-a-foto");
    await expectEnlargedTextFits(adminPage, [320, 390], width => capture(adminPage, testInfo, `10-decisao-ampliada-${width}`));
    await adminPage.setViewportSize({ width: 390, height: 844 });
    await click(business.getByRole("button", { name: /^Encerrar e tirar 1 foto/u }));
    await expect(business).toHaveCount(0);
    await capture(adminPage, testInfo, "11-decisao-confirmada");
    await showAdministratorMail(page, userCredentials.email, "Decidimos sobre sua denúncia no Tudo Macaé", () => capture(page, testInfo, "12-email-da-decisao"), "Motivo: A fachada não é imagem íntima.");

    await adminPage.goto(`/admin/anuncios/${adFixture.id}`);
    await expectPhotosLoaded(adminPage, 1);
    const ownerPage = adminPage;
    await (await waitForHydration(pageObject(ownerPage).getByRole("checkbox", { name: "Devolver a foto 1" }))).check();
    await pageObject(ownerPage).getByRole("region", { name: "Fotos fora do site" }).getByLabel("Motivo", { exact: true }).fill("Conferimos com o anunciante.");
    await capture(ownerPage, testInfo, "13-devolver-foto");
    await click(pageObject(ownerPage).getByRole("button", { name: "Devolver ao site" }));
    await expect(pageObject(ownerPage).getByText("Fotos devolvidas ao site.")).toBeVisible();
    await capture(ownerPage, testInfo, "14-foto-devolvida");

    await adminPage.goto("/admin/historico");
    await expect(pageObject(adminPage).getByRole("main")).toContainText("Retirou fotos de");
    await capture(adminPage, testInfo, "15-historico");
    // The link in the daily digest, opened as its own page load.
    const fromDigest = await admin.newPage();
    for (const size of [{ width: 390, height: 664 }, { width: 1280, height: 500 }]) {
      await fromDigest.setViewportSize(size);
      await fromDigest.goto("about:blank");
      await fromDigest.goto(`/admin/historico#denuncia-business-${adProfileFixture.id}`);
      await expect(pageObject(fromDigest).locator("li:focus")).toContainText("Decidiu denúncias sobre");
      await expect(pageObject(fromDigest).locator("li:focus")).toBeInViewport({ ratio: 0.9 });
    }
    await expectEnlargedTextFits(adminPage, [320, 390]);
  }
  finally {
    await admin.close();
    await visitor.close();
  }
});
