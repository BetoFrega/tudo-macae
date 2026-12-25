import { expect, test } from "@playwright/test";
import { getImageProps } from "next/image.js";
import { cardImageSizes } from "@/app/noticias/cardImageSizes";
import { articlePhotoSizes } from "@/features/news/components/articlePhotoSizes";
import { pageObject } from "../_helpers/fixtures/POMs/pageObject";

/**
 * Only a browser resolves `sizes` against the viewport, the screen's shape, the density and the pointer. The E2E stack serves covers without
 * width variants, so this renders the page's own `sizes` with Next's candidates on a blank page.
 */
const origin = "http://covers.test";

function photoWith(sizes: string, width: number, height: number) {
  return getImageProps({
    src: `${origin}/cover`,
    alt: "Capa",
    width,
    height,
    sizes,
    loader: ({ src, width: candidate }) => `${src}/${candidate}`,
  }).props;
}

interface CoverCase {
  name: string;
  /** CSS pixels, after page zoom. */
  viewport: number;
  /** CSS pixels. Page zoom leaves it alone in Chromium and divides it in Firefox. */
  screen: { width: number; height: number };
  /** Device pixels per CSS pixel, after page zoom. */
  density: number;
  touch: boolean;
  expected: number;
}

const cardCases: CoverCase[] = [
  { name: "celular de 390 px, densidade 3", viewport: 390, screen: { width: 390, height: 844 }, density: 3, touch: true, expected: 750 },
  { name: "celular de 412 px, densidade 2,625", viewport: 412, screen: { width: 412, height: 915 }, density: 2.625, touch: true, expected: 750 },
  { name: "celular de 430 px, densidade 3", viewport: 430, screen: { width: 430, height: 932 }, density: 3, touch: true, expected: 828 },
  { name: "celular de 412 px, densidade 2", viewport: 412, screen: { width: 412, height: 915 }, density: 2, touch: true, expected: 828 },
  { name: "celular de 412 px, densidade 2, zoom de 150%", viewport: 275, screen: { width: 412, height: 915 }, density: 3, touch: true, expected: 750 },
  { name: "celular de 412 px, densidade 2, zoom de 150% no Firefox", viewport: 275, screen: { width: 275, height: 610 }, density: 3, touch: true, expected: 750 },
  { name: "celular de 450 px, densidade 2", viewport: 450, screen: { width: 450, height: 982 }, density: 2, touch: true, expected: 1080 },
  { name: "celular de 450 px, densidade 2, zoom de 125%", viewport: 360, screen: { width: 450, height: 982 }, density: 2.5, touch: true, expected: 828 },
  { name: "celular de 450 px, densidade 2, zoom de 125% no Firefox", viewport: 360, screen: { width: 360, height: 786 }, density: 2.5, touch: true, expected: 828 },
  { name: "celular de 412 px, densidade 2,4, zoom de 110%", viewport: 375, screen: { width: 412, height: 915 }, density: 2.64, touch: true, expected: 1080 },
  { name: "celular de 540 px, densidade 2", viewport: 540, screen: { width: 540, height: 1200 }, density: 2, touch: true, expected: 1080 },
  { name: "celular de 540 px, densidade 2, zoom de 150%", viewport: 360, screen: { width: 540, height: 1200 }, density: 3, touch: true, expected: 1080 },
  { name: "celular de 540 px, densidade 2, zoom de 150% no Firefox (igual a um celular de 360 px)", viewport: 360, screen: { width: 360, height: 800 }, density: 3, touch: true, expected: 750 },
  { name: "celular de 444 px, densidade 2,4", viewport: 444, screen: { width: 444, height: 988 }, density: 2.4, touch: true, expected: 1080 },
  { name: "celular de 444 px, densidade 2,4, zoom de 115%", viewport: 386, screen: { width: 444, height: 988 }, density: 2.76, touch: true, expected: 1080 },
  { name: "celular de 393 px, densidade 2,75", viewport: 393, screen: { width: 393, height: 873 }, density: 2.75, touch: true, expected: 750 },
  { name: "celular de 360 px, densidade 3", viewport: 360, screen: { width: 360, height: 800 }, density: 3, touch: true, expected: 750 },
  { name: "celular de 384 px, densidade 2,8125", viewport: 384, screen: { width: 384, height: 854 }, density: 2.8125, touch: true, expected: 750 },
  { name: "celular de 412 px, densidade 2,625, zoom de 150%", viewport: 275, screen: { width: 412, height: 915 }, density: 3.9375, touch: true, expected: 1080 },
  { name: "janela com toque de 720 px, zoom de 150%", viewport: 480, screen: { width: 1440, height: 900 }, density: 3, touch: true, expected: 1920 },
  { name: "tablet de 800 px no Firefox, zoom de 200%", viewport: 400, screen: { width: 400, height: 640 }, density: 4, touch: true, expected: 1920 },
  { name: "monitor ultrawide em retrato com mouse, zoom de 300%", viewport: 480, screen: { width: 1440, height: 3440 }, density: 3, touch: false, expected: 1920 },
  { name: "monitor ultrawide em retrato com toque, zoom de 300%", viewport: 480, screen: { width: 1440, height: 3440 }, density: 3, touch: true, expected: 1920 },
  { name: "monitor ultrawide em retrato com toque, zoom de 300% no Firefox", viewport: 480, screen: { width: 480, height: 1147 }, density: 3, touch: true, expected: 1920 },
  { name: "monitor ultrawide em retrato com toque, zoom de 350% no Firefox", viewport: 411, screen: { width: 411, height: 983 }, density: 3.5, touch: true, expected: 1920 },
  { name: "monitor de 1080 px em retrato com toque, zoom de 300%", viewport: 360, screen: { width: 1080, height: 2560 }, density: 3, touch: true, expected: 1080 },
  { name: "monitor de 1200 px em retrato com toque, zoom de 300%", viewport: 400, screen: { width: 1200, height: 2560 }, density: 3, touch: true, expected: 1200 },
  { name: "monitor de 1200 px em retrato com toque, zoom de 300% no Firefox (igual a um celular)", viewport: 400, screen: { width: 400, height: 853 }, density: 3, touch: true, expected: 828 },
  { name: "celular de 448 px, densidade 3", viewport: 448, screen: { width: 448, height: 997 }, density: 3, touch: true, expected: 1080 },
  { name: "janela com mouse de 750 px, zoom de 200%", viewport: 375, screen: { width: 1440, height: 900 }, density: 4, touch: false, expected: 1920 },
  { name: "desktop de 1024 px, densidade 1", viewport: 1024, screen: { width: 1024, height: 768 }, density: 1, touch: false, expected: 384 },
];

/** The rule for phones is the one the blog list's cases cover; these check the article's own widths. */
const articleCases: CoverCase[] = [
  { name: "celular de 390 px, densidade 3", viewport: 390, screen: { width: 390, height: 844 }, density: 3, touch: true, expected: 750 },
  { name: "celular de 412 px, densidade 2,625", viewport: 412, screen: { width: 412, height: 915 }, density: 2.625, touch: true, expected: 750 },
  { name: "celular de 412 px, densidade 2", viewport: 412, screen: { width: 412, height: 915 }, density: 2, touch: true, expected: 828 },
  { name: "celular de 540 px, densidade 2", viewport: 540, screen: { width: 540, height: 1200 }, density: 2, touch: true, expected: 1080 },
  { name: "janela de 700 px, densidade 1", viewport: 700, screen: { width: 1440, height: 900 }, density: 1, touch: false, expected: 640 },
  { name: "tablet de 768 px, densidade 1", viewport: 768, screen: { width: 768, height: 1024 }, density: 1, touch: true, expected: 750 },
  { name: "tablet de 768 px, densidade 2", viewport: 768, screen: { width: 768, height: 1024 }, density: 2, touch: true, expected: 1920 },
  { name: "desktop de 1024 px, densidade 1", viewport: 1024, screen: { width: 1024, height: 768 }, density: 1, touch: false, expected: 1080 },
];

const photos = [
  { place: "capa do blog", photo: photoWith(cardImageSizes, 600, 400), cases: cardCases },
  { place: "foto da matéria", photo: photoWith(articlePhotoSizes, 960, 640), cases: articleCases },
];

for (const { place, photo, cases } of photos) {
  for (const { name, viewport, screen, density, touch, expected } of cases) {
    test(`${place}: ${name} pede ${expected} px`, async ({ browser }) => {
      const context = await browser.newContext({
        viewport: { width: viewport, height: 800 },
        screen,
        deviceScaleFactor: density,
        hasTouch: touch,
        isMobile: touch,
      });
      try {
        const page = await context.newPage();
        await page.route(`${origin}/**`, route => route.fulfill(new URL(route.request().url()).pathname === "/"
          ? {
              contentType: "text/html",
              body: `<meta name="viewport" content="width=device-width"><img alt="${photo.alt}" src="${photo.src}" srcset="${photo.srcSet}" sizes="${photo.sizes}">`,
            }
          : { contentType: "image/svg+xml", body: "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"3\" height=\"2\"/>" }));
        await page.goto(`${origin}/`);
        await expect(pageObject(page).getByRole("img", { name: "Capa", exact: true })).toHaveJSProperty("currentSrc", `${origin}/cover/${expected}`);
      }
      finally {
        await context.close();
      }
    });
  }
}
