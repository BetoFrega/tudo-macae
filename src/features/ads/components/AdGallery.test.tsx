// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { AdGallery } from "./AdGallery";

afterEach(() => {
  vi.unstubAllEnvs();
});

test("requests gallery and thumbnail candidates from the ad photo route", () => {
  vi.stubEnv("NODE_ENV", "production");
  const source = (id: string) =>
    `/api/anuncios/ad-1/fotos/${id}`;

  render(
    <AdGallery
      title="Bicicleta"
      images={[
        { id: "front", path: "ad-images/ad-1/front.webp", order: 0, url: source("front") },
        { id: "side", path: "ad-images/ad-1/side.webp", order: 1, url: source("side") },
      ]}
    />,
  );

  expect(screen.getByRole("img", { name: "Bicicleta" }).getAttribute("srcset"))
    .toContain("/api/anuncios/ad-1/fotos/front?w=");
  expect(screen.getByRole("img", { name: "Foto 1" }).getAttribute("srcset"))
    .toContain("/api/anuncios/ad-1/fotos/front?w=");
});

interface Screen {
  /** Viewport width in CSS pixels. */
  viewport: number;
  density: number;
  /** The browser's default font size, which `rem` in a media query follows. */
  fontSize?: number;
}

/** The width of the candidate a browser takes from the photo's `srcset` and `sizes` on that screen. */
function requestedPhotoWidth({ viewport, density, fontSize = 16 }: Screen) {
  const { unmount } = render(
    <AdGallery title="Bicicleta" images={[{ id: "front", path: "front.webp", order: 0, url: "/api/anuncios/ad-1/fotos/front" }]} />,
  );
  const photo = screen.getByRole("img", { name: "Bicicleta" });
  const entry = photo.getAttribute("sizes")!.split(", ").find(size =>
    Array.from(size.matchAll(/\(min-(width|resolution): ([\d.]+)(?:rem|dppx)\)/gu)).every(([, feature, value]) =>
      feature === "width" ? viewport >= Number(value) * fontSize : density >= Number(value)))!;
  const [, length, unit] = /([\d.]+)(vw|rem)$/u.exec(entry)!;
  const needed = Number(length) * (unit === "vw" ? viewport / 100 : fontSize) * density;
  const candidates = Array.from(photo.getAttribute("srcset")!.matchAll(/ (\d+)w/gu), match => Number(match[1]));
  unmount();
  return candidates.find(candidate => candidate >= needed) ?? candidates.at(-1)!;
}

/** The width of the 16:9 viewer in the ad page's grid, inside its border. */
function viewerWidth({ viewport, fontSize = 16 }: Screen) {
  const page = Math.min(viewport - 2 * fontSize, 56 * fontSize);
  return (viewport >= 48 * fontSize ? (page - 4 * fontSize) * 2 / 3 + 2 * fontSize : page) - 2;
}

test.each([1200, 1201, 1220, 1254, 1255, 1920])(
  "requests the 828 px photo on a density 2 desktop %i px wide",
  (viewport) => {
    expect(requestedPhotoWidth({ viewport, density: 2 })).toBe(828);
  },
);

test("requests a phone photo at the width a 4:3 photo is shown", () => {
  expect(requestedPhotoWidth({ viewport: 411, density: 2.625 })).toBe(828);
  expect(requestedPhotoWidth({ viewport: 411, density: 1 })).toBe(640);
});

test.each([16, 20, 24, 32])("covers a photo that fills the viewer with a %i px default font", (fontSize) => {
  for (const density of [1, 1.1, 1.25, 1.5, 2, 3]) {
    for (let viewport = 320; viewport <= 2560; viewport += 16) {
      const size = { viewport, density, fontSize };
      expect(requestedPhotoWidth(size), JSON.stringify(size)).toBeGreaterThanOrEqual(viewerWidth(size));
    }
  }
}, 60_000);
