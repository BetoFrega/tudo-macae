import type { Page } from "@playwright/test";
import { pageObject } from "../_helpers/fixtures/POMs/pageObject";
import { expect, test } from "../_helpers/fixtures/readonly-category-test";
import { expectEnlargedTextFits } from "../_helpers/expectEnlargedTextFits";
import { expectNothingCut } from "../_helpers/expectNothingCut";
import { makePng } from "../../_helpers/makePng";
import { makeRandomString } from "../../_helpers/makeRandomString";

const SMALL_PNG = makePng(48, 32);

/**
 * An ad photo is validated and processed by the acervo's image code, yet the
 * photo still lives in the ad document, under `ad-images/`, and no media is
 * registered in the acervo. This covers the round trip through that code; the
 * refusal of a non-image file is in PublicationJourney.photos.test.tsx.
 */
test.describe("Anúncio com foto", () => {
  test("Anunciante cria um anúncio com foto, e a foto sobrevive à edição", async ({
    page,
    verifiedUserCredentials: userCredentials,
    authentication,
    header,
    createAdPage,
    adDetailsPage,
    editAdPage,
    categoryFixture,
  }) => {
    const adTitle = `Bicicleta seminova ${makeRandomString()}`;
    const photoTitle = `Frente da bicicleta ${makeRandomString()}`;
    const secondPhotoTitle = `Lateral da bicicleta ${makeRandomString()}`;

    await authentication.login(userCredentials);
    await header.clickCreateAd();

    await test.step("Publicar o anúncio com uma foto", async () => {
      const releaseConversion = await holdPhotoConversion(page);
      await createAdPage.choosePhoto("bicicleta.png", "image/png", SMALL_PNG);
      const processing = pageObject(page).getByRole("button", { name: "Processando foto...", exact: true });
      await expect(processing).toBeVisible();
      await expectEnlargedTextFits(page, [320, 390], () => expectNothingCut(processing));
      await releaseConversion();
      await expect(createAdPage.photoCounter).toHaveText("1/3");
      await createAdPage.photoTitleField().fill(photoTitle);

      await createAdPage.fillTitle(adTitle);
      await createAdPage.selectCategory(categoryFixture.category.name);
      await createAdPage.selectSubcategory(categoryFixture.subcategory.name);
      await createAdPage.fillAdText(`Bicicleta em bom estado ${makeRandomString()}`);
      await createAdPage.submit();
      await createAdPage.finishPublication();
    });

    await page.waitForURL(/anuncio\/\w+\/[\w-]+$/);

    await test.step("A foto aparece no anúncio, guardada com o anúncio", async () => {
      const photo = pageObject(page).getByRole("img", { name: photoTitle }).filter({ visible: true });
      await expect(photo).toBeVisible();

      const source = (await photo.getAttribute("src")) ?? "";
      expect(decodeURIComponent(decodeURIComponent(source)))
        .toMatch(/\/api\/anuncios\/[^/"?]+\/fotos\/[^/"?]+/);
      await expect(photo).not.toHaveJSProperty("naturalWidth", 0);
      const jpeg = await page.request.get(source, { headers: { accept: "image/jpeg" } });
      expect(jpeg.status()).toBe(200);
      expect(jpeg.headers()["content-type"]).toBe("image/jpeg");

      await expect(pageObject(page).getByText("Este anúncio não possui fotos.").filter({ visible: true })).not.toBeVisible();
    });

    const editedText = `Bicicleta revisada esta semana ${makeRandomString()}`;

    await test.step("Editar o anúncio, com a foto já lá", async () => {
      await adDetailsPage.clickEdit();
      await expect(editAdPage.photoCounter).toHaveText("1/3");
      await expect(editAdPage.photoTitleField()).toHaveValue(photoTitle);
      const preview = pageObject(page).getByRole("img", { name: photoTitle }).filter({ visible: true });
      await expect(preview).toBeVisible();
      await expect(preview).not.toHaveJSProperty("naturalWidth", 0);
      const previewSource = new URL((await preview.getAttribute("src")) ?? "", page.url());
      expect(previewSource.origin).toBe(new URL(page.url()).origin);
      expect(previewSource.pathname).toMatch(/^\/api\/anuncios\/[^/]+\/fotos\/[^/]+$/u);
      expect(previewSource.searchParams.get("w")).toMatch(/^\d+$/u);

      await editAdPage.choosePhoto("lateral.png", "image/png", SMALL_PNG);
      await expect(editAdPage.photoCounter).toHaveText("2/3");
      await editAdPage.photoTitleField(1).fill(secondPhotoTitle);
      await expectEnlargedTextFits(page, [320, 390], () => expectNothingCut(editAdPage.photoTitleField(1)));

      await editAdPage.fillAdText(editedText);
      await editAdPage.saveChanges();
    });

    await test.step("O texto mudou e a foto continua lá", async () => {
      await page.waitForURL(/anuncio\/\w+\/[\w-]+$/);
      await expect(pageObject(page).getByText(editedText).filter({ visible: true })).toBeVisible();
      const photo = pageObject(page).getByRole("button", { name: photoTitle }).getByRole("img", { name: photoTitle });
      await expect(photo).toBeVisible();
      await expect(photo).not.toHaveJSProperty("naturalWidth", 0);
      const secondPhoto = pageObject(page).getByRole("button", { name: secondPhotoTitle }).getByRole("img", { name: secondPhotoTitle });
      await expect(secondPhoto).toBeVisible();
      await expect(secondPhoto).not.toHaveJSProperty("naturalWidth", 0);
    });

    await test.step("A listagem preserva a foto pelo fallback local controlado", async () => {
      await page.goto("/#classificados");
      const cardPhoto = pageObject(page)
        .getByRole("img", { name: adTitle })
        .filter({ visible: true });
      await expect(cardPhoto).toBeVisible();
      await expect(cardPhoto).not.toHaveJSProperty("naturalWidth", 0);
    });
  });
});

/** Keeps the browser's image conversion pending until the returned function runs. */
async function holdPhotoConversion(page: Page) {
  const release = await page.evaluateHandle(() => {
    const convert = HTMLCanvasElement.prototype.toBlob;
    const held: (() => void)[] = [];
    HTMLCanvasElement.prototype.toBlob = function (...options) {
      held.push(() => convert.apply(this, options));
    };
    return () => {
      HTMLCanvasElement.prototype.toBlob = convert;
      held.forEach(run => run());
    };
  });
  return () => release.evaluate(run => run());
}
